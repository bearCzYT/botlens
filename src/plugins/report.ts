import * as fs from 'fs';
import * as path from 'path';
import type { Plugin, PluginContext } from '../core/types';
import { vendorById } from '../core/vendors';

const PROMPT = `You write meeting reports from a speaker-labelled transcript. Each line looks like
"[hh:mm:ss] **Speaker:** text". Attribute statements, decisions and tasks to the right speaker by name.
Output Markdown with sections: Summary, Decisions, Action items (owner, task, due if mentioned),
Open questions, and Per-speaker highlights.
Use only information present in the transcript. Write in the language of the transcript.`;

/**
 * Optional plugin: turns a transcript into a report with an LLM.
 * Connection kind "llm": config { vendor, endpoint, model }, secret = API key.
 * Vendor presets live in core/vendors.ts (Anthropic, OpenAI, Gemini, DeepSeek,
 * Azure OpenAI, Grok, Mistral, Groq, OpenRouter, Together, Perplexity, Cohere,
 * Ollama, LM Studio, vLLM...).
 */
export const reportPlugin: Plugin = {
  manifest: {
    id: 'report', name: 'Meeting report (LLM)', version: '0.2.0',
    description: 'Generates a speaker-attributed meeting report from a transcript with the LLM vendor of your choice.',
    requires: ['llm'],
  },

  activate(ctx: PluginContext) {
    let connectionId = '';
    let auto = true;
    let postChannelId = '';

    async function complete(text: string): Promise<string> {
      const c = ctx.connections.get(connectionId);
      if (!c) throw new Error('Select an LLM connection first');
      const key = ctx.connections.secret(c.id) ?? '';
      const preset = vendorById(c.config.vendor) ?? vendorById(c.config.vendor === 'compatible' ? 'vllm' : 'openai')!;
      const model = c.config.model || preset.model;
      const base = (c.config.endpoint || preset.endpoint).replace(/\/+$/, '');
      const fail = async (r: Response) => { throw new Error(`LLM error ${r.status}: ${(await r.text()).slice(0, 300)}`); };

      if (preset.protocol === 'anthropic') {
        const r = await fetch(`${base}/v1/messages`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
          body: JSON.stringify({ model, max_tokens: 4096, system: PROMPT, messages: [{ role: 'user', content: text }] }),
        });
        if (!r.ok) await fail(r);
        const j: any = await r.json();
        return (j.content ?? []).map((b: any) => b.text ?? '').join('');
      }
      const azure = preset.protocol === 'azure';
      const url = azure ? `${base}/chat/completions?api-version=${c.config.apiVersion || '2024-10-21'}` : `${base}/chat/completions`;
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (key) headers[azure ? 'api-key' : 'Authorization'] = azure ? key : `Bearer ${key}`;
      const r = await fetch(url, {
        method: 'POST', headers,
        body: JSON.stringify({ model, messages: [{ role: 'system', content: PROMPT }, { role: 'user', content: text }] }),
      });
      if (!r.ok) await fail(r);
      const j: any = await r.json();
      return j.choices?.[0]?.message?.content ?? '';
    }

    function header(dir: string): string {
      try {
        const m = JSON.parse(fs.readFileSync(path.join(dir, 'meeting.json'), 'utf8'));
        const mins = Math.round(m.durationMs / 60000);
        return `Meeting in voice channel "${m.channel}", started ${new Date(m.startedAt).toISOString()}, ${mins} min.\n` +
          `Participants (speakers): ${m.tracks.map((t: any) => t.name).join(', ')}\n\nTranscript:\n`;
      } catch { return ''; }
    }

    const pipe = (dir: string, state: string, pct: number, detail = '') =>
      ctx.bus.emit('pipeline', { dir, stage: 'report', state, pct, detail });

    async function make(dir: string, text: string) {
      pipe(dir, 'running', 30, 'Waiting for the LLM');
      try {
        const out = await complete(header(dir) + text);
        const file = path.join(dir, 'report.md');
        fs.writeFileSync(file, out, 'utf8');
        pipe(dir, 'done', 100, 'report.md');
        ctx.bus.emit('report.ready', { dir, file });
        if (postChannelId) ctx.bus.emit('report.deliver', { channelId: postChannelId, dir, file, text: out });
        return file;
      } catch (e) {
        pipe(dir, 'error', 0, String((e as Error).message ?? e));
        throw e;
      }
    }

    ctx.rpc('configure', (a: { connectionId: string; auto: boolean; postChannelId?: string }) => {
      connectionId = a.connectionId; auto = a.auto; postChannelId = a.postChannelId ?? '';
    });
    ctx.rpc('run', (a: { dir: string }) => make(a.dir, fs.readFileSync(path.join(a.dir, 'transcript.md'), 'utf8')));
    ctx.bus.on('transcript.ready', (t: { dir: string; text: string }) => {
      if (!auto) return pipe(t.dir, 'skipped', 0, 'Automatic report is off');
      if (!connectionId) return pipe(t.dir, 'skipped', 0, 'No LLM connection selected (Plugins & add-ons)');
      make(t.dir, t.text).catch(() => { /* reported through pipeline event */ });
    });
  },
};
