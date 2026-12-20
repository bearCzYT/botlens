import { app, BrowserWindow, ipcMain, safeStorage, shell } from 'electron';
import * as path from 'path';
import * as fs from 'fs';
import { EventBus } from '../core/eventBus';
import { ConnectionStore, type Cipher } from '../core/connectionStore';
import { PluginHost } from '../core/pluginHost';
import { LLM_VENDORS } from '../core/vendors';
import { discordPlugin } from '../plugins/discord';
import { recorderPlugin } from '../plugins/recorder';
import { transcribePlugin } from '../plugins/transcribe';
import { reportPlugin } from '../plugins/report';
import { whisperLocalPlugin } from '../plugins/whisperLocal';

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
let win: BrowserWindow | undefined;
let outputDir = '';
let dataDir = '';

// Events never forwarded raw to the UI (high volume).
const NOT_FORWARDED = new Set(['voice.pcm']);

async function core(name: string, a: any): Promise<unknown> {
  switch (name) {
    case 'connections.list': return store.list(a?.kind);
    case 'connections.create': return store.create(a);
    case 'connections.update': return store.update(a.id, a);
    case 'connections.remove': return store.remove(a.id);
    case 'vendors.list': return LLM_VENDORS;
    case 'plugins.list': return host.list();
    case 'plugins.setEnabled': await host.setEnabled(a.id, a.on); return host.list();
    case 'settings.overview':
      return { dataDir, outputDir, connections: store.list(), plugins: host.list() };
    case 'settings.wipe':
      store.clear();
      return true;
    case 'shell.openExternal': {
      const u = new URL(String(a.url));
      if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Only http(s) links can be opened');
      return shell.openExternal(u.toString());
    }
    case 'shell.open': {
      const target = path.resolve(String(a.path));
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
  host = new PluginHost({ bus, store, dataDir, outputDir }, path.join(dataDir, 'plugins-state.json'));
  for (const p of [discordPlugin, recorderPlugin, transcribePlugin, reportPlugin, whisperLocalPlugin]) host.register(p);
  host.loadExternal();
  await host.startAll();

  ipcMain.handle('core', async (_e, name: string, args: unknown) => {
    try { return { ok: true, value: await core(name, args) }; }
    catch (e) { return { ok: false, error: String((e as Error).message ?? e) }; }
  });

  win = new BrowserWindow({
    width: 1200, height: 780, minWidth: 900, minHeight: 600, title: 'BotLens',
    backgroundColor: '#1e1f22', autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  win.webContents.session.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'media'));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
  bus.onAny((ev, payload) => {
    if (!NOT_FORWARDED.has(ev) && win && !win.isDestroyed()) win.webContents.send('bus', ev, payload);
  });
  await win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
});

app.on('window-all-closed', async () => { await host?.stopAll(); app.quit(); });
