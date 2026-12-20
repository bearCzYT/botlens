import * as fs from 'fs';
import * as path from 'path';
import { spawn, execFile, type ChildProcess } from 'child_process';
import type { Plugin, PluginContext } from '../core/types';

/**
 * Add-on: installs and runs a local Whisper server (whisper.cpp `whisper-server`)
 * and registers it as an "stt" connection. The server lives and dies with the app.
 * Windows only for now. Downloads happen only when the user clicks Install:
 *   - binaries: GitHub releases of ggml-org/whisper.cpp
 *   - models:   huggingface.co/ggerganov/whisper.cpp
 */
export const MODELS: Record<string, { label: string; mb: number }> = {
  tiny: { label: 'tiny (fastest, weakest)', mb: 75 },
  base: { label: 'base', mb: 142 },
  small: { label: 'small (good balance)', mb: 466 },
  medium: { label: 'medium', mb: 1500 },
  'large-v3-turbo': { label: 'large-v3-turbo (best, needs GPU)', mb: 1620 },
};
const PORT = 8178;
let stopFn: (() => void) | undefined;

interface Cfg { installed: boolean; model: string; variant: string; autostart: boolean; exe: string; connectionId: string }

export const whisperLocalPlugin: Plugin = {
  manifest: {
    id: 'whisper-local', name: 'Local Whisper (add-on)', version: '0.1.0',
    description: 'One-click local speech-to-text server (whisper.cpp). Runs only while BotLens is running.',
  },

  activate(ctx: PluginContext) {
    const cfgFile = path.join(ctx.dataDir, 'config.json');
    let cfg: Cfg = { installed: false, model: 'base', variant: 'cpu', autostart: true, exe: '', connectionId: '' };
    try { cfg = { ...cfg, ...JSON.parse(fs.readFileSync(cfgFile, 'utf8')) }; } catch { /* first run */ }
    const save = () => fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2));
    let proc: ChildProcess | undefined;
    let lastError = '';
    const progress = (phase: string, pct: number) => ctx.bus.emit('addon.progress', { id: 'whisper-local', phase, pct });

    const running = () => !!proc && proc.exitCode === null;
    const status = () => ({ ...cfg, running: running(), port: PORT, error: lastError, models: MODELS, platformOk: process.platform === 'win32' });

    async function download(url: string, dest: string, phase: string) {
      const r = await fetch(url, { headers: { 'user-agent': 'botlens' } });
      if (!r.ok || !r.body) throw new Error(`Download failed (${r.status}) ${url}`);
      const total = Number(r.headers.get('content-length') ?? 0);
      const out = fs.createWriteStream(dest);
      let got = 0;
      const reader = (r.body as ReadableStream<Uint8Array>).getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        got += value.length;
        if (!out.write(value)) await new Promise<void>(res => out.once('drain', () => res()));
        progress(phase, total ? Math.round((got / total) * 100) : 0);
      }
      await new Promise<void>((res, rej) => out.end((e: unknown) => (e ? rej(e) : res())));
    }

    async function findAsset(variant: string): Promise<string> {
      const r = await fetch('https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=30', { headers: { 'user-agent': 'botlens' } });
      if (!r.ok) throw new Error(`GitHub API error ${r.status}`);
      const wanted = variant === 'cuda'
        ? [/^whisper-bin-win-cuda-12.*-x64\.zip$/, /^whisper-cublas-12.*-bin-x64\.zip$/]
        : [/^whisper-bin-x64\.zip$/];
      for (const rel of (await r.json()) as any[]) {
        for (const re of wanted) {
          const a = (rel.assets ?? []).find((x: any) => re.test(x.name));
          if (a) return a.browser_download_url;
        }
      }
      throw new Error('No matching whisper.cpp Windows release found');
    }

    function findExe(dir: string): string {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { const f = findExe(p); if (f) return f; }
        else if (e.name.toLowerCase() === 'whisper-server.exe') return p;
      }
      return '';
    }

    const unzip = (zip: string, dest: string) => new Promise<void>((res, rej) =>
      execFile('powershell.exe', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${dest}' -Force`],
        e => (e ? rej(e) : res())));

    async function install(a: { model: string; variant: string }) {
      if (process.platform !== 'win32') throw new Error('Automatic install is Windows-only for now');
      if (!MODELS[a.model]) throw new Error('Unknown model');
      stop();
      const bin = path.join(ctx.dataDir, 'bin'), models = path.join(ctx.dataDir, 'models');
      fs.mkdirSync(bin, { recursive: true }); fs.mkdirSync(models, { recursive: true });
      progress('Looking up release', 0);
      const url = await findAsset(a.variant);
      const zip = path.join(ctx.dataDir, 'whisper.zip');
      await download(url, zip, 'Downloading whisper.cpp');
      progress('Extracting', 0);
      fs.rmSync(bin, { recursive: true, force: true });
      await unzip(zip, bin);
      fs.rmSync(zip, { force: true });
      const exe = findExe(bin);
      if (!exe) throw new Error('whisper-server.exe not found in the downloaded release');
      const modelFile = path.join(models, `ggml-${a.model}.bin`);
      if (!fs.existsSync(modelFile)) {
        await download(`https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-${a.model}.bin`, modelFile + '.part', `Downloading model ${a.model}`);
        fs.renameSync(modelFile + '.part', modelFile);
      }
      if (cfg.connectionId) ctx.connections.remove(cfg.connectionId);
      const conn = ctx.connections.create({
        kind: 'stt', name: 'Local Whisper',
        config: { endpoint: `http://127.0.0.1:${PORT}/v1`, model: a.model, addon: 'whisper-local' },
      });
      cfg = { ...cfg, installed: true, model: a.model, variant: a.variant, exe, connectionId: conn.id };
      save(); progress('Done', 100);
      await start();
      return { ...status(), connectionId: conn.id };
    }

    async function start() {
      if (!cfg.installed || running()) return status();
      const model = path.join(ctx.dataDir, 'models', `ggml-${cfg.model}.bin`);
      lastError = '';
      proc = spawn(cfg.exe, ['-m', model, '--host', '127.0.0.1', '--port', String(PORT), '--inference-path', '/v1/audio/transcriptions', '-l', 'auto'],
        { cwd: path.dirname(cfg.exe), windowsHide: true });
      let tail = '';
      proc.stderr?.on('data', d => { tail = (tail + d).slice(-600); });
      proc.on('exit', code => { if (code) lastError = `whisper-server exited (${code}): ${tail.trim().slice(-200)}`; ctx.bus.emit('addon.status', status()); });
      proc.on('error', e => { lastError = String(e.message); });
      await new Promise(r => setTimeout(r, 1200));
      ctx.bus.emit('addon.status', status());
      return status();
    }

    function stop() { if (running()) proc!.kill(); proc = undefined; }

    ctx.rpc('status', () => status());
    ctx.rpc('install', install);
    ctx.rpc('start', start);
    ctx.rpc('stop', () => { stop(); ctx.bus.emit('addon.status', status()); return status(); });
    ctx.rpc('setAutostart', (a: { on: boolean }) => { cfg.autostart = a.on; save(); return status(); });
    ctx.rpc('uninstall', () => {
      stop();
      if (cfg.connectionId) ctx.connections.remove(cfg.connectionId);
      fs.rmSync(path.join(ctx.dataDir, 'bin'), { recursive: true, force: true });
      fs.rmSync(path.join(ctx.dataDir, 'models'), { recursive: true, force: true });
      cfg = { ...cfg, installed: false, exe: '', connectionId: '' }; save();
      return status();
    });

    if (cfg.installed && cfg.autostart) void start();
    stopFn = stop;
  },

  deactivate() { stopFn?.(); },
};
