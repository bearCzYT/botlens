import * as fs from 'fs';
import * as path from 'path';
import { toWhisperWav } from '../core/audio';
import type { Plugin, PluginContext } from '../core/types';

interface Seg { start: number; end: number; text: string; speaker: string }

/**
 * Optional plugin: transcribes recordings through any OpenAI-compatible
 * `/audio/transcriptions` endpoint (OpenAI, local whisper servers, etc.).
 * Needs a connection of kind "stt": config { endpoint, model }, secret = API key (optional).
 *
 * Progress is published as `pipeline { dir, stage:'transcribe', state, pct, detail }`.
 */
export const transcribePlugin: Plugin = {
  manifest: {
    id: 'transcribe', name: 'Transcription (Whisper)', version: '0.2.0',
    description: 'Transcribes finished recordings via an OpenAI-compatible Whisper endpoint.',
    requires: ['stt'],
  },

  activate(ctx: PluginContext) {
    let connectionId = '';
    let auto = true;
    const pipe = (dir: string, state: string, pct: number, detail = '') =>
      ctx.bus.emit('pipeline', { dir, stage: 'transcribe', state, pct, detail });

    async function transcribe(dir: string, tracks: { name: string; file: string }[]) {
      const c = ctx.connections.get(connectionId);
      if (!c) throw new Error('No transcription connection selected');
      const key = ctx.connections.secret(c.id);
      const url = c.config.endpoint.replace(/\/+$/, '') + '/audio/transcriptions';
      const segs: Seg[] = [];
      let i = 0;
      for (const t of tracks) {
        pipe(dir, 'running', Math.round((i / tracks.length) * 100), `${t.name} (${i + 1}/${tracks.length})`);
        i++;
        const form = new FormData();
        form.append('file', new Blob([new Uint8Array(toWhisperWav(fs.readFileSync(t.file)))], { type: 'audio/wav' }), path.basename(t.file));
        form.append('model', c.config.model || 'whisper-1');
        form.append('response_format', 'verbose_json');
        if (c.config.language) form.append('language', c.config.language);
        const res = await fetch(url, { method: 'POST', body: form, headers: key ? { Authorization: `Bearer ${key}` } : {} });
        if (!res.ok) throw new Error(`Transcription failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
        const j: any = await res.json();
        for (const s of j.segments ?? [{ start: 0, end: 0, text: j.text ?? '' }]) {
          if (String(s.text).trim()) segs.push({ start: s.start, end: s.end, text: String(s.text).trim(), speaker: t.name });
        }
      }
      segs.sort((a, b) => a.start - b.start);
      const fmt = (s: number) => new Date(s * 1000).toISOString().substr(11, 8);
      const md = segs.map(s => `[${fmt(s.start)}] **${s.speaker}:** ${s.text}`).join('\n\n');
      const file = path.join(dir, 'transcript.md');
      fs.writeFileSync(file, md || '(no speech detected)', 'utf8');
      pipe(dir, 'done', 100, `${segs.length} segments`);
      ctx.bus.emit('transcript.ready', { dir, file, text: md });
      return file;
    }

    const run = async (dir: string) => {
      const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meeting.json'), 'utf8'));
      try { return await transcribe(dir, meta.tracks); }
      catch (e) { pipe(dir, 'error', 0, String((e as Error).message ?? e)); throw e; }
    };

    ctx.rpc('configure', (a: { connectionId: string; auto: boolean }) => { connectionId = a.connectionId; auto = a.auto; });
    ctx.rpc('run', (a: { dir: string }) => run(a.dir));
    ctx.bus.on('recording.finished', rec => {
      if (!auto) return pipe(rec.dir, 'skipped', 0, 'Automatic transcription is off');
      if (!connectionId) return pipe(rec.dir, 'skipped', 0, 'No transcription connection selected (Plugins & add-ons)');
      run(rec.dir).catch(() => { /* reported through pipeline event */ });
    });
  },
};
