import * as fs from 'fs';
import * as path from 'path';
import type { Plugin, PluginContext, PluginManifest } from './types';
import type { EventBus } from './eventBus';
import type { ConnectionStore } from './connectionStore';

export interface PluginStatus extends PluginManifest {
  enabled: boolean;
  external: boolean;
  error?: string;
}

interface Entry { plugin: Plugin; external: boolean; active: boolean; error?: string; rpcs: string[] }

/**
 * Loads plugins, tracks which are enabled and routes UI calls to plugin RPCs.
 * External plugins live in `<dataDir>/plugins/<id>/` with a `plugin.json`
 * whose `main` exports a Plugin-like object ({ activate, deactivate }).
 */
export class PluginHost {
  private entries = new Map<string, Entry>();
  private rpcs = new Map<string, (args: any) => unknown | Promise<unknown>>();
  private enabled: Record<string, boolean> = {};

  constructor(
    private deps: { bus: EventBus; store: ConnectionStore; dataDir: string; outputDir: string },
    private stateFile: string,
  ) {
    try { this.enabled = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { /* first run */ }
  }

  register(plugin: Plugin, external = false): void {
    this.entries.set(plugin.manifest.id, { plugin, external, active: false, rpcs: [] });
  }

  loadExternal(): void {
    const root = path.join(this.deps.dataDir, 'plugins');
    if (!fs.existsSync(root)) return;
    for (const dir of fs.readdirSync(root)) {
      try {
        const manifest: PluginManifest & { main: string } = JSON.parse(
          fs.readFileSync(path.join(root, dir, 'plugin.json'), 'utf8'));
        const mod = require(path.join(root, dir, manifest.main));
        this.register({ manifest, activate: mod.activate, deactivate: mod.deactivate }, true);
      } catch (e) {
        console.error(`[plugins] failed to load ${dir}`, e);
      }
    }
  }

  private persist(): void {
    fs.mkdirSync(path.dirname(this.stateFile), { recursive: true });
    fs.writeFileSync(this.stateFile, JSON.stringify(this.enabled, null, 2));
  }

  isEnabled(id: string): boolean {
    const e = this.entries.get(id);
    if (!e) return false;
    if (e.plugin.manifest.builtin) return true;
    return this.enabled[id] ?? !!e.plugin.manifest.defaultEnabled;
  }

  async startAll(): Promise<void> {
    for (const id of this.entries.keys()) if (this.isEnabled(id)) await this.activate(id);
  }

  private async activate(id: string): Promise<void> {
    const e = this.entries.get(id);
    if (!e || e.active) return;
    const { bus, store, dataDir, outputDir } = this.deps;
    const pdir = path.join(dataDir, 'plugin-data', id);
    fs.mkdirSync(pdir, { recursive: true });
    const tag = `[${id}]`;
    const ctx: PluginContext = {
      bus, dataDir: pdir, outputDir,
      log: {
        info: (...a) => console.log(tag, ...a),
        warn: (...a) => console.warn(tag, ...a),
        error: (...a) => console.error(tag, ...a),
      },
      connections: {
        list: k => store.list(k),
        get: cid => store.get(cid),
        secret: cid => store.secret(cid),
        create: i => store.create(i),
        remove: cid => store.remove(cid),
      },
      rpc: (name, handler) => {
        const key = `${id}.${name}`;
        this.rpcs.set(key, handler);
        e.rpcs.push(key);
      },
    };
    try {
      await e.plugin.activate(ctx);
      e.active = true;
      e.error = undefined;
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
    e.rpcs = [];
    e.active = false;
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
    }));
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
