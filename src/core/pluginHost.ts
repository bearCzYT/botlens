import * as fs from 'fs';
import * as path from 'path';
import { PLUGIN_API_VERSION, type Plugin, type PluginContext, type PluginManifest, type Exporter } from './types';
import type { EventBus } from './eventBus';
import type { ConnectionStore } from './connectionStore';
import { sha256, verifyFiles, VALID_ID, type InstalledMeta } from './registry';
import { writeJsonAtomic, readJson, listFiles } from './fsutil';

export interface PluginStatus extends PluginManifest {
  enabled: boolean;
  external: boolean;
  version: string;
  /** Not installed from the catalogue and not yet approved by the user. */
  untrusted: boolean;
  /** Installed files no longer match the recorded hashes. */
  tampered: boolean;
  error?: string;
}

interface Entry {
  plugin: Plugin; external: boolean; active: boolean; error?: string; rpcs: string[]; exporters: string[];
  dir?: string; untrusted: boolean; tampered: boolean;
}

type ExporterEntry = Exporter & { pluginId: string };

/**
 * Loads plugins, tracks which are enabled and routes UI calls to plugin RPCs.
 * External plugins live in `<dataDir>/plugins/<id>/` with `plugin.json` (+ `main` module).
 *  - Installed from the catalogue: files are hash-verified at install and at every load.
 *  - Copied in by hand: never executed until the user explicitly trusts that exact code (hash).
 */
export class PluginHost {
  private entries = new Map<string, Entry>();
  private rpcs = new Map<string, (args: any) => unknown | Promise<unknown>>();
  private enabled: Record<string, boolean> = {};
  private trusted: Record<string, string> = {};
  /** What the catalogue installed (kept in the app's own state, not in the plugin folder, so a plugin cannot vouch for itself). */
  private catalogue: Record<string, { version: string; files: { path: string; sha256: string }[] }> = {};
  readonly exporters = new Map<string, ExporterEntry>();

  constructor(
    private deps: { bus: EventBus; store: ConnectionStore; dataDir: string; outputDir: string },
    private stateFile: string,
  ) {
    const s = readJson<any>(stateFile, {});
    this.enabled = s.enabled ?? {}; this.trusted = s.trusted ?? {}; this.catalogue = s.catalogue ?? {};
  }

  get pluginsRoot() { return path.join(this.deps.dataDir, 'plugins'); }

  register(plugin: Plugin, opts: { external?: boolean; dir?: string; untrusted?: boolean; tampered?: boolean; error?: string } = {}): void {
    this.entries.set(plugin.manifest.id, {
      plugin, external: !!opts.external, active: false, rpcs: [], exporters: [], dir: opts.dir,
      untrusted: !!opts.untrusted, tampered: !!opts.tampered, error: opts.error,
    });
  }

  /** Hash of the whole plugin folder (every file the plugin could load). */
  private hashOf(dir: string): string {
    const h = listFiles(dir).map(f => f + '\u0000' + sha256(fs.readFileSync(path.join(dir, f)))).join('\n');
    return sha256(h);
  }

  /** Called after a successful catalogue install. */
  recordInstall(meta: InstalledMeta): void {
    this.catalogue[meta.id] = { version: meta.version, files: meta.files };
    this.persist();
  }

  /** Reads one plugin folder. Code is only `require`d when it is verified or trusted. */
  loadOne(dir: string): string | undefined {
    try {
      const manifest: PluginManifest & { main?: string } = JSON.parse(fs.readFileSync(path.join(dir, 'plugin.json'), 'utf8'));
      const main = manifest.main ?? 'index.js';
      if (!VALID_ID.test(String(manifest.id)) || manifest.id !== path.basename(dir)) throw new Error(`Plugin folder name must equal its id (${manifest.id})`);
      if (path.isAbsolute(main) || path.relative(dir, path.join(dir, main)).startsWith('..')) throw new Error('Plugin main must stay inside its folder');
      const stub = (error?: string): Plugin => ({ manifest, activate() { throw new Error(error ?? 'Not loaded'); } });
      if ((manifest.apiVersion ?? 1) > PLUGIN_API_VERSION) {
        this.register(stub('Needs a newer BotLens'), { external: true, dir, error: 'Needs a newer BotLens' });
        return manifest.id;
      }
      const rec = this.catalogue[manifest.id];
      const fromCatalogue = !!rec;
      if (fromCatalogue && !verifyFiles(dir, rec.files)) {
        this.register(stub('Files were modified after install'), { external: true, dir, tampered: true, error: 'Files were modified after install. Reinstall from the catalogue.' });
        return manifest.id;
      }
      if (!fromCatalogue && this.trusted[manifest.id] !== this.hashOf(dir)) {
        this.register(stub('Untrusted'), { external: true, dir, untrusted: true });
        return manifest.id;
      }
      const full = path.join(dir, main);
      delete require.cache[require.resolve(full)];
      const mod = require(full);
      this.register({ manifest, activate: mod.activate, deactivate: mod.deactivate }, { external: true, dir });
      return manifest.id;
    } catch (e) {
      console.error(`[plugins] failed to load ${dir}`, e);
      return undefined;
    }
  }

  loadExternal(): void {
    if (!fs.existsSync(this.pluginsRoot)) return;
    for (const d of fs.readdirSync(this.pluginsRoot)) {
      if (d.startsWith('.')) continue;
      const dir = path.join(this.pluginsRoot, d);
      if (fs.statSync(dir).isDirectory()) this.loadOne(dir);
    }
  }

  private persist(): void {
    writeJsonAtomic(this.stateFile, { enabled: this.enabled, trusted: this.trusted, catalogue: this.catalogue });
  }

  isEnabled(id: string): boolean {
    const e = this.entries.get(id);
    if (!e || e.untrusted || e.tampered) return false;
    if (e.plugin.manifest.builtin) return true;
    return this.enabled[id] ?? false;
  }

  async startAll(): Promise<void> {
    for (const id of this.entries.keys()) if (this.isEnabled(id)) await this.activate(id);
  }

  /** Approve a hand-copied plugin: stores the hash of its exact code. */
  async trust(id: string): Promise<void> {
    const e = this.entries.get(id);
    if (!e?.dir || !e.untrusted) return;
    this.trusted[id] = this.hashOf(e.dir);
    this.persist();
    this.entries.delete(id);
    this.loadOne(e.dir);
  }

  /** (Re)load a freshly installed plugin and enable it. */
  async installed(id: string): Promise<void> {
    await this.unload(id);
    const dir = path.join(this.pluginsRoot, id);
    this.loadOne(dir);
    this.enabled[id] = true;
    this.persist();
    await this.activate(id);
  }

  async unload(id: string): Promise<void> {
    await this.deactivate(id);
    this.entries.delete(id);
  }

  async uninstall(id: string): Promise<void> {
    const e = this.entries.get(id);
    if (!e?.external || !e.dir) return;
    await this.unload(id);
    fs.rmSync(e.dir, { recursive: true, force: true });
    delete this.enabled[id]; delete this.catalogue[id]; delete this.trusted[id];
    this.persist();
  }

  settingsFile(id: string) {
    if (!VALID_ID.test(id)) throw new Error('Invalid plugin id'); return path.join(this.deps.dataDir, 'plugin-data', id, 'settings.json'); }
  getSettings(id: string): Record<string, any> {
    const e = this.entries.get(id);
    const out: Record<string, any> = {};
    for (const f of e?.plugin.manifest.ui?.settings ?? []) if ('default' in f && f.default !== undefined) out[f.key] = f.default;
    try { Object.assign(out, JSON.parse(fs.readFileSync(this.settingsFile(id), 'utf8'))); } catch { /* defaults */ }
    return out;
  }
  setSettings(id: string, patch: Record<string, unknown>): Record<string, any> {
    if (!this.entries.has(id)) throw new Error('Unknown plugin');
    const cur: Record<string, any> = {};
    try { Object.assign(cur, JSON.parse(fs.readFileSync(this.settingsFile(id), 'utf8'))); } catch { /* none */ }
    Object.assign(cur, patch);
    writeJsonAtomic(this.settingsFile(id), cur);
    this.deps.bus.emit('plugin.settings', { id });
    return this.getSettings(id);
  }
  clearSettings(): void {
    for (const id of this.entries.keys()) fs.rmSync(this.settingsFile(id), { force: true });
    this.trusted = {}; this.persist();
  }

  private async activate(id: string): Promise<void> {
    const e = this.entries.get(id);
    if (!e || e.active || e.untrusted || e.tampered) return;
    const { bus, store, dataDir, outputDir } = this.deps;
    const pdir = path.join(dataDir, 'plugin-data', id);
    fs.mkdirSync(pdir, { recursive: true });
    const tag = `[${id}]`;
    const ctx: PluginContext = {
      apiVersion: PLUGIN_API_VERSION, bus, dataDir: pdir, outputDir,
      log: { info: (...a) => console.log(tag, ...a), warn: (...a) => console.warn(tag, ...a), error: (...a) => console.error(tag, ...a) },
      settings: { get: () => this.getSettings(id), set: p => { this.setSettings(id, p); } },
      connections: {
        list: k => store.list(k), get: cid => store.get(cid), secret: cid => store.secret(cid),
        create: i => store.create(i), remove: cid => store.remove(cid),
      },
      exporters: { register: x => { this.exporters.set(x.id, { ...x, pluginId: id }); e.exporters.push(x.id); } },
      call: (name, args) => this.call(name, args),
      rpc: (name, handler) => { const key = `${id}.${name}`; this.rpcs.set(key, handler); e.rpcs.push(key); },
    };
    try {
      await e.plugin.activate(ctx);
      e.active = true; e.error = undefined;
    } catch (err) {
      e.error = String((err as Error).message ?? err);
      console.error(`[plugins] ${id} failed to activate`, err);
    }
  }

  private async deactivate(id: string): Promise<void> {
    const e = this.entries.get(id);
    if (!e || !e.active) return;
    try { await e.plugin.deactivate?.(); } catch (err) { console.error(err); }
    for (const k of e.rpcs) this.rpcs.delete(k);
    for (const x of e.exporters) this.exporters.delete(x);
    e.rpcs = []; e.exporters = []; e.active = false;
  }

  async setEnabled(id: string, on: boolean): Promise<void> {
    const e = this.entries.get(id);
    if (!e || e.plugin.manifest.builtin) return;
    this.enabled[id] = on;
    this.persist();
    on ? await this.activate(id) : await this.deactivate(id);
  }

  list(): PluginStatus[] {
    return [...this.entries.values()].map(e => ({
      ...e.plugin.manifest, enabled: e.active, external: e.external, error: e.error,
      untrusted: e.untrusted, tampered: e.tampered,
    }));
  }

  /** Manifests of active plugins (used for connection kinds, recording stages, voice controls). */
  activeManifests(): PluginManifest[] {
    return [...this.entries.values()].filter(e => e.active).map(e => e.plugin.manifest);
  }

  async call(name: string, args: unknown): Promise<unknown> {
    const h = this.rpcs.get(name);
    if (!h) throw new Error(`Unknown or disabled method: ${name}`);
    return h(args);
  }

  async stopAll(): Promise<void> {
    for (const id of [...this.entries.keys()]) await this.deactivate(id);
  }
}
