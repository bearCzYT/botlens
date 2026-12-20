import { app, BrowserWindow, ipcMain, safeStorage, shell } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { EventBus } from '../core/eventBus';
import { ConnectionStore, type Cipher } from '../core/connectionStore';
import { PluginHost } from '../core/pluginHost';
import { KV } from '../core/kv';
import { TemplateStore, fileExporter, renderExport } from '../core/exports';
import { DEFAULT_REGISTRY, fetchRegistry, installFromRegistry } from '../core/registry';
import { PLUGIN_API_VERSION } from '../core/types';
import { Updater } from '../core/updater';
import { discordPlugin } from '../plugins/discord';
import { recorderPlugin } from '../plugins/recorder';

const cipher: Cipher = {
  encrypt(plain) {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('OS secure storage is unavailable; cannot save secrets');
    return safeStorage.encryptString(plain).toString('base64');
  },
  decrypt: enc => safeStorage.decryptString(Buffer.from(enc, 'base64')),
};

const bus = new EventBus();
let store: ConnectionStore;
let host: PluginHost;
let kv: KV;
let templates: TemplateStore;
let updater: Updater;
let win: BrowserWindow | undefined;
let outputDir = '';
let dataDir = '';

// Events never forwarded raw to the UI (high volume).
const NOT_FORWARDED = new Set(['voice.pcm']);

const registryBase = () => String(kv.get('registry', '') || process.env.BOTLENS_REGISTRY || DEFAULT_REGISTRY);
const recordingsDir = () => path.join(outputDir, 'recordings');
function inRecordings(dir: string): string {
  const p = path.resolve(String(dir));
  if (!p.startsWith(path.resolve(recordingsDir()) + path.sep)) throw new Error('Path not allowed');
  return p;
}

async function core(name: string, a: any): Promise<unknown> {
  switch (name) {
    /* connections */
    case 'connections.list': return store.list(a?.kind);
    case 'connections.create': return store.create(a);
    case 'connections.update': return store.update(a.id, a);
    case 'connections.remove': return store.remove(a.id);
    case 'connections.kinds': return host.activeManifests().flatMap(m => m.connectionKinds ?? []);

    /* plugins */
    case 'plugins.list': return host.list();
    case 'plugins.setEnabled': await host.setEnabled(a.id, a.on); return host.list();
    case 'plugins.trust': await host.trust(a.id); return host.list();
    case 'plugins.settings.get': return host.getSettings(a.id);
    case 'plugins.settings.set': return host.setSettings(a.id, a.patch);
    case 'plugins.status': {
      const m = host.activeManifests().find(x => x.id === a.id);
      return m?.ui?.statusRpc ? host.call(`${a.id}.${m.ui.statusRpc}`, undefined) : null;
    }
    case 'plugins.catalogue': {
      const source = registryBase();
      try {
        const reg = await fetchRegistry(source);
        const have = new Map(host.list().map(p => [p.id, p]));
        return { source, plugins: reg.plugins.map(p => ({
          ...p, installed: have.has(p.id) && !!have.get(p.id)!.external, installedVersion: have.get(p.id)?.version,
          incompatible: (p.apiVersion ?? 1) > PLUGIN_API_VERSION })) };
      } catch (e) { return { source, error: String((e as Error).message ?? e), plugins: [] }; }
    }
    case 'plugins.install': {
      const source = registryBase();
      const entry = (await fetchRegistry(source)).plugins.find(p => p.id === a.id);
      if (!entry) throw new Error('Plugin not found in the catalogue');
      if ((entry.apiVersion ?? 1) > PLUGIN_API_VERSION) throw new Error('This plugin needs a newer BotLens');
      await installFromRegistry(source, entry, host.pluginsRoot);
      await host.installed(entry.id);
      return host.list();
    }
    case 'plugins.uninstall': await host.uninstall(a.id); return host.list();

    /* export templates and exporters */
    case 'export.templates': return templates.list();
    case 'export.saveTemplate': return templates.save(a);
    case 'export.deleteTemplate': templates.remove(a.id); return true;
    case 'export.exporters':
      return [fileExporter, ...host.exporters.values()].map(e => ({ id: e.id, label: e.label, description: e.description, fields: e.fields ?? [] }));
    case 'export.preview': {
      const t = templates.get(a.templateId); if (!t) throw new Error('Template not found');
      return renderExport(inRecordings(a.dir), t).markdown;
    }
    case 'export.run': {
      const t = templates.get(a.templateId); if (!t) throw new Error('Template not found');
      const exp = a.exporterId === 'file' ? fileExporter : host.exporters.get(a.exporterId);
      if (!exp) throw new Error('Exporter not available (is its plugin enabled?)');
      const dir = inRecordings(a.dir);
      return exp.run({ dir, ...renderExport(dir, t) }, a.options ?? {});
    }

    /* updates */
    case 'update.state': return updater.state;
    case 'update.check': return updater.check();
    case 'update.download': return updater.download();
    case 'update.install': return updater.install();

    /* app preferences & settings page */
    case 'ui.get': return kv.get(a.key, a.fallback);
    case 'ui.set': kv.set(a.key, a.value); return true;
    case 'settings.overview':
      return { dataDir, outputDir, registry: registryBase(), connections: store.list(), plugins: host.list(), templates: templates.list().filter(t => !t.builtin) };
    case 'settings.wipe':
      store.clear(); kv.clear(); templates.clear(); host.clearSettings();
      return true;

    case 'shell.openExternal': {
      const u = new URL(String(a.url));
      if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Only http(s) links can be opened');
      return shell.openExternal(u.toString());
    }
    case 'shell.open': {
      const target = path.resolve(outputDir, String(a.path));
      if (!target.startsWith(path.resolve(outputDir)) && target !== path.resolve(dataDir)) throw new Error('Path not allowed');
      fs.mkdirSync(target, { recursive: true });
      return shell.openPath(target);
    }
    default: return host.call(name, a);
  }
}

app.whenReady().then(async () => {
  dataDir = app.getPath('userData');
  outputDir = path.join(app.getPath('documents'), 'BotLens');
  fs.mkdirSync(outputDir, { recursive: true });
  store = new ConnectionStore(path.join(dataDir, 'connections.json'), cipher);
  kv = new KV(path.join(dataDir, 'ui.json'));
  templates = new TemplateStore(path.join(dataDir, 'templates.json'));
  host = new PluginHost({ bus, store, dataDir, outputDir }, path.join(dataDir, 'plugins-state.json'));
  updater = new Updater(bus, app.getVersion(), app.isPackaged);
  for (const p of [discordPlugin, recorderPlugin]) host.register(p);
  host.loadExternal();
  // Plugins may suggest a setting for another plugin (e.g. Local Whisper selects itself for transcription once).
  bus.on('settings.suggest', (s: { pluginId: string; patch: Record<string, unknown>; onlyIfEmpty?: string }) => {
    if (s.onlyIfEmpty && host.getSettings(s.pluginId)[s.onlyIfEmpty]) return;
    host.setSettings(s.pluginId, s.patch);
  });
  await host.startAll();

  ipcMain.handle('core', async (_e, name: string, args: unknown) => {
    try { return { ok: true, value: await core(name, args) }; }
    catch (e) { return { ok: false, error: String((e as Error).message ?? e) }; }
  });

  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 960, minHeight: 620, title: 'BotLens', backgroundColor: '#0c0e13', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, '..', 'preload', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.webContents.session.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'media'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  bus.onAny((ev, payload) => {
    if (!NOT_FORWARDED.has(ev) && win && !win.isDestroyed()) win.webContents.send('bus', ev, payload);
  });
  await win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  if (kv.get('autoCheckUpdates', true)) setTimeout(() => void updater.check(), 5000);
});

app.on('window-all-closed', async () => { await host?.stopAll(); app.quit(); });
