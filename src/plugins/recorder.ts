import * as fs from 'fs';
import * as path from 'path';
import type { Plugin, PluginContext } from '../core/types';
import { currentVoiceName } from './discord';

const RATE = 48000, CH = 2, BYTES = 2;
const BPS = RATE * CH * BYTES; // bytes per second

interface Track { name: string; file: string; fd: number; bytes: number }
interface Session { dir: string; start: number; tracks: Map<string, Track>; channel: string }

export function wavHeader(dataBytes: number): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + dataBytes, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(CH, 22);
  h.writeUInt32LE(RATE, 24); h.writeUInt32LE(BPS, 28); h.writeUInt16LE(CH * BYTES, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(dataBytes, 40);
  return h;
}

const safe = (s: string) => s.replace(/[^\w.-]+/g, '_').slice(0, 40) || 'user';

/**
 * Records one WAV per speaker. Silence between utterances is padded so all
 * tracks share the same timeline (start of recording = 0). Emits
 * `recording.finished { dir, tracks:[{userId,name,file}], durationMs, channel }`.
 */
export const recorderPlugin: Plugin = {
  manifest: {
    id: 'recorder', name: 'Meeting recorder', version: '0.1.0', builtin: true,
    description: 'Records per-speaker audio tracks of a voice channel.',
  },

  activate(ctx: PluginContext) {
    let s: Session | undefined;

    ctx.bus.on('voice.pcm', ({ userId, t, pcm }: { userId: string; t: number; pcm: Buffer }) => {
      if (!s) return;
      let tr = s.tracks.get(userId);
      if (!tr) {
        const name = currentVoiceName(userId);
        const file = path.join(s.dir, `${safe(name)}-${userId}.wav`);
        const fd = fs.openSync(file, 'w');
        fs.writeSync(fd, wavHeader(0));
        tr = { name, file, fd, bytes: 0 };
        s.tracks.set(userId, tr);
      }
      // Align to wall clock: pad silence if this frame starts after the track end.
      const wantBytes = Math.floor(((t - s.start) / 1000) * RATE) * CH * BYTES;
      const gap = wantBytes - tr.bytes - pcm.length;
      if (gap > 0.1 * BPS) {
        const pad = gap - (gap % (CH * BYTES));
        const zero = Buffer.alloc(Math.min(pad, 1 << 20));
        let left = pad;
        while (left > 0) {
          const n = Math.min(left, zero.length);
          fs.writeSync(tr.fd, zero, 0, n); tr.bytes += n; left -= n;
        }
      }
      fs.writeSync(tr.fd, pcm); tr.bytes += pcm.length;
    });

    const stop = () => {
      if (!s) return;
      const cur = s; s = undefined;
      const durationMs = Date.now() - cur.start;
      const tracks = [...cur.tracks.entries()].map(([userId, t]) => {
        fs.writeSync(t.fd, wavHeader(t.bytes), 0, 44, 0);
        fs.closeSync(t.fd);
        return { userId, name: t.name, file: t.file };
      });
      const meta = { channel: cur.channel, startedAt: cur.start, durationMs, tracks };
      fs.writeFileSync(path.join(cur.dir, 'meeting.json'), JSON.stringify(meta, null, 2));
      ctx.bus.emit('recording.state', { recording: false });
      ctx.bus.emit('recording.finished', { dir: cur.dir, ...meta });
      return meta;
    };

    ctx.rpc('start', (a: { channel?: string }) => {
      if (s) return { dir: s.dir };
      const start = Date.now();
      const stamp = new Date(start).toISOString().replace(/[:.]/g, '-');
      const dir = path.join(ctx.outputDir, 'recordings', stamp);
      fs.mkdirSync(dir, { recursive: true });
      s = { dir, start, tracks: new Map(), channel: a?.channel ?? '' };
      ctx.bus.emit('recording.state', { recording: true, startedAt: start, dir });
      return { dir };
    });
    ctx.rpc('stop', () => stop() ?? null);
    ctx.rpc('state', () => ({ recording: !!s, startedAt: s?.start, dir: s?.dir }));
    ctx.bus.on('voice.state', (v: { channelId: string | null }) => { if (!v.channelId) stop(); });
  },
};
