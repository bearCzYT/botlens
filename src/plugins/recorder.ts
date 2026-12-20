import * as fs from 'fs';
import * as path from 'path';
import type { Plugin, PluginContext } from '../core/types';
import { currentVoiceName } from './discord';
import { wavHeader, repairWav } from '../core/audio';
import { searchRecordings } from '../core/search';

const RATE = 48000, CH = 2, BYTES = 2;
const BPS = RATE * CH * BYTES; // bytes per second

interface Track { userId: string; name: string; file: string; fd: number; bytes: number; failed?: boolean }
interface Session { dir: string; start: number; tracks: Map<string, Track>; channel: string; timer: NodeJS.Timeout }

const safe = (s: string) => s.replace(/[^\w.-]+/g, '_').slice(0, 40) || 'user';
const SAFE_FILE = /^[\w.-]+\.(md|txt|json)$/;

/**
 * Records one WAV per speaker. Silence between utterances is padded so all tracks share one
 * timeline (start of recording = 0).
 *
 * Crash safety: `meeting.json` is written when recording starts (`finished:false`) and WAV
 * headers are refreshed every few seconds. If the app dies, the next `list` call repairs
 * the headers from the file sizes and marks the recording `recovered`.
 */
export const recorderPlugin: Plugin = {
  manifest: {
    id: 'recorder', name: 'Meeting recorder', version: '0.2.0', builtin: true, apiVersion: 1,
    description: 'Records per-speaker audio tracks of a voice channel and manages finished recordings.',
  },

  activate(ctx: PluginContext) {
    let s: Session | undefined;
    const root = path.join(ctx.outputDir, 'recordings');

    const writeMeta = (cur: Session, finished: boolean, extra: Record<string, unknown> = {}) => {
      const meta = {
        channel: cur.channel, startedAt: cur.start, finished,
        durationMs: Date.now() - cur.start,
        tracks: [...cur.tracks.values()].map(t => ({ userId: t.userId, name: t.name, file: t.file })), ...extra,
      };
      fs.writeFileSync(path.join(cur.dir, 'meeting.json'), JSON.stringify(meta, null, 2));
      return meta;
    };

    ctx.bus.on('voice.pcm', ({ userId, t, pcm }: { userId: string; t: number; pcm: Buffer }) => {
      if (!s) return;
      let tr = s.tracks.get(userId);
      if (!tr) {
        const name = currentVoiceName(userId);
        const file = path.join(s.dir, `${safe(name)}-${userId}.wav`);
        const fd = fs.openSync(file, 'w');
        fs.writeSync(fd, wavHeader(0), 0, 44, 0);
        tr = { userId, name, file, fd, bytes: 0 };
        s.tracks.set(userId, tr);
        writeMeta(s, false);
      }
      // Align to the wall clock: pad silence if this frame starts after the track end.
      const wantBytes = Math.floor(((t - s.start) / 1000) * RATE) * CH * BYTES;
      const gap = wantBytes - tr.bytes - pcm.length;
      if (gap > 0.1 * BPS) {
        let left = gap - (gap % (CH * BYTES));
        const zero = Buffer.alloc(Math.min(left, 1 << 20));
        while (left > 0) { const n = Math.min(left, zero.length); fs.writeSync(tr.fd, zero, 0, n, 44 + tr.bytes); tr.bytes += n; left -= n; }
      }
      // Explicit file positions everywhere: header rewrites at offset 0 must never move the write cursor.
      try { fs.writeSync(tr.fd, pcm, 0, pcm.length, 44 + tr.bytes); tr.bytes += pcm.length; }
      catch (e) { if (!tr.failed) { tr.failed = true; ctx.bus.emit('plugin.error', { plugin: 'recorder', message: `Cannot write audio: ${(e as Error).message}` }); } }
    });

    const stop = () => {
      if (!s) return;
      const cur = s; s = undefined;
      clearInterval(cur.timer);
      for (const t of cur.tracks.values()) {
        fs.writeSync(t.fd, wavHeader(t.bytes), 0, 44, 0);
        fs.closeSync(t.fd);
      }
      const meta = writeMeta(cur, true);
      ctx.bus.emit('recording.state', { recording: false });
      ctx.bus.emit('pipeline', { dir: cur.dir, stage: 'record', state: 'done', pct: 100, detail: `${meta.tracks.length} speaker(s)` });
      ctx.bus.emit('recording.finished', { dir: cur.dir, ...meta });
      return meta;
    };

    ctx.rpc('start', (a: { channel?: string }) => {
      if (s) return { dir: s.dir };
      const start = Date.now();
      const dir = path.join(root, new Date(start).toISOString().replace(/[:.]/g, '-'));
      fs.mkdirSync(dir, { recursive: true });
      const cur: Session = { dir, start, tracks: new Map(), channel: a?.channel ?? '', timer: setInterval(() => {
        for (const t of cur.tracks.values()) { try { fs.writeSync(t.fd, wavHeader(t.bytes), 0, 44, 0); } catch { /* closed */ } }
      }, 3000) };
      s = cur;
      writeMeta(cur, false);
      ctx.bus.emit('recording.state', { recording: true, startedAt: start, dir });
      return { dir };
    });
    ctx.rpc('stop', () => stop() ?? null);
    ctx.rpc('state', () => ({ recording: !!s, startedAt: s?.start, dir: s?.dir }));
    ctx.bus.on('voice.state', (v: { channelId: string | null }) => { if (!v.channelId) stop(); });

    // --- browsing finished recordings (restricted to the recordings folder) ---
    const inside = (dir: string) => {
      const p = path.resolve(dir);
      if (!p.startsWith(path.resolve(root) + path.sep)) throw new Error('Path not allowed');
      return p;
    };
    /** Repairs recordings left unfinished by a crash. */
    const recover = (dir: string, meta: any) => {
      let longest = 0;
      for (const t of meta.tracks ?? []) { try { longest = Math.max(longest, repairWav(t.file)); } catch { /* missing */ } }
      meta.finished = true; meta.recovered = true;
      meta.durationMs = Math.max(meta.durationMs ?? 0, Math.round((longest / BPS) * 1000));
      fs.writeFileSync(path.join(dir, 'meeting.json'), JSON.stringify(meta, null, 2));
    };
    ctx.rpc('list', () => {
      if (!fs.existsSync(root)) return [];
      return fs.readdirSync(root).sort().reverse().flatMap(name => {
        const dir = path.join(root, name);
        try {
          const m = JSON.parse(fs.readFileSync(path.join(dir, 'meeting.json'), 'utf8'));
          if (m.finished === false && dir !== s?.dir) recover(dir, m);
          return [{ dir, channel: m.channel, startedAt: m.startedAt, durationMs: m.durationMs, speakers: m.tracks.map((t: any) => t.name),
            recovered: !!m.recovered, files: fs.readdirSync(dir), live: dir === s?.dir }];
        } catch { return []; }
      });
    });
    ctx.rpc('read', (a: { dir: string; file: string }) => {
      if (!SAFE_FILE.test(a.file)) throw new Error('Not allowed');
      return fs.readFileSync(path.join(inside(a.dir), a.file), 'utf8');
    });
    ctx.rpc('delete', (a: { dir: string }) => {
      const p = inside(a.dir);
      if (s && path.resolve(s.dir) === p) throw new Error('Stop the recording before deleting it');
      fs.rmSync(p, { recursive: true, force: true }); return true;
    });
    ctx.rpc('search', (a: { query: string }) => searchRecordings(root, String(a.query ?? '')));
  },

  deactivate() { /* an active recording is finalised by the voice.state leave handler or recovered on next start */ },
};
