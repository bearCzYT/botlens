import * as fs from 'fs';
import * as path from 'path';
import type { Plugin, PluginContext } from '../core/types';

const PROMPT = `You write meeting reports from a transcript. Output Markdown with sections:
Summary, Decisions, Action items (owner, task, due if mentioned), Open questions.
Use only information present in the transcript. Write in the language of the transcript.`;

/**
 * Optional plugin: turns a transcript into a report with an LLM.
 * Connection kind "llm": config { vendor: anthropic|openai|compatible, endpoint, model }, secret = API key.
 * "compatible" covers Ollama, vLLM, LM Studio and anything speaking /chat/completions.
 */
export const reportPlugin: Plugin = {
  manifest: {
    id: 'report', name: 'Meeting report (LLM)', version: '0.1.0',
    description: 'Generates a meeting report from a transcript using Anthropic, OpenAI or a local OpenAI-compatible server.',
    requires: ['llm'],
  },

  activate(ctx: PluginContext) {
    let connectionId = '';
    let auto = true;

    async function complete(text: string): Promise<string> {
      const c = ctx.connections.get(connectionId);
      if (!c) throw new Error('Select an LLM connection first');
      const key = ctx.connections.secret(c.id);
      const vendor = c.config.vendor || 'compatible';
      const model = c.config.model;
      if (!model) throw new Error('LLM connection has no model');
      if (vendor === 'anthropic') {
        const base = (c.config.endpoint || 'https://api.anthropic.com').replace(/\/+$/, '');
        const r = await fetch(`${base}/v1/messages`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-api-key': key ?? '', 'anthropic-version': '2023-06-01' },
          body: JSON.stringify({ model, max_tokens: 4096, system: PROMPT, messages: [{ role: 'user', content: text }] }),
        });
        if (!r.ok) throw new Error(`LLM error ${r.status}: ${(await r.text()).slice(0, 200)}`);
        const j: any = await r.json();
        return (j.content ?? []).map((b: any) => b.text ?? '').join('');
      }
      const base = (c.config.endpoint || (vendor === 'openai' ? 'https://api.openai.com/v1' : 'http://localhost:11434/v1')).replace(/\/+$/, '');
      const r = await fetch(`${base}/chat/completions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
        body: JSON.stringify({ model, messages: [{ role: 'system', content: PROMPT }, { role: 'user', content: text }] }),
      });
      if (!r.ok) throw new Error(`LLM error ${r.status}: ${(await r.text()).slice(0, 200)}`);
      const j: any = await r.json();
      return j.choices?.[0]?.message?.content ?? '';
    }

    async function make(dir: string, text: string) {
      const out = await complete(text);
      const file = path.join(dir, 'report.md');
      fs.writeFileSync(file, out, 'utf8');
      ctx.bus.emit('report.ready', { dir, file });
      return file;
    }

    ctx.rpc('configure', (a: { connectionId: string; auto: boolean }) => { connectionId = a.connectionId; auto = a.auto; });
    ctx.rpc('run', (a: { dir: string }) => make(a.dir, fs.readFileSync(path.join(a.dir, 'transcript.md'), 'utf8')));
    ctx.bus.on('transcript.ready', (t: { dir: string; text: string }) => {
      if (auto && connectionId) make(t.dir, t.text).catch(e => ctx.bus.emit('plugin.error', { plugin: 'report', message: String(e.message ?? e) }));
    });
  },
};
