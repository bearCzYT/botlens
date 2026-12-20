import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { markdownToHtml, PRINT_CSS } from './markdown';
import type { Exporter } from './types';

export interface Template { id: string; name: string; body: string; builtin?: boolean }

export const DEFAULT_TEMPLATES: Template[] = [
  { id: 'minutes', name: 'Meeting minutes', builtin: true, body:
`# {{title}}

**Date:** {{date}} · **Duration:** {{duration}} · **Speakers:** {{speakers}}

## Report

{{report}}

## Transcript

{{transcript}}
` },
  { id: 'report', name: 'Report only', builtin: true, body: '# {{title}}\n\n_{{date}}_\n\n{{report}}\n' },
  { id: 'transcript', name: 'Transcript only', builtin: true, body: '# {{title}}\n\n_{{date}} · {{speakers}}_\n\n{{transcript}}\n' },
];

/** Values available as {{placeholders}} in templates. */
export function buildValues(dir: string): Record<string, string> {
  const read = (f: string) => { try { return fs.readFileSync(path.join(dir, f), 'utf8'); } catch { return ''; } };
  let meta: any = {};
  try { meta = JSON.parse(read('meeting.json')); } catch { /* ignore */ }
  const start = meta.startedAt ? new Date(meta.startedAt) : undefined;
  const mins = Math.max(1, Math.round((meta.durationMs ?? 0) / 60000));
  return {
    title: `Meeting${meta.channel ? ' – ' + meta.channel : ''}`,
    channel: meta.channel ?? '',
    date: start ? start.toLocaleString() : '',
    duration: `${mins} min`,
    speakers: (meta.tracks ?? []).map((t: any) => t.name).join(', '),
    transcript: read('transcript.md') || '_(no transcript)_',
    report: read('report.md') || '_(no report)_',
    folder: dir,
  };
}

export function renderTemplate(body: string, values: Record<string, string>): string {
  return body.replace(/\{\{\s*(\w+)\s*\}\}/g, (_m, k) => values[k] ?? '');
}

export class TemplateStore {
  private items: Template[] = [];
  constructor(private file: string) {
    try { this.items = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none yet */ }
  }
  list(): Template[] { return [...DEFAULT_TEMPLATES, ...this.items]; }
  get(id: string): Template | undefined { return this.list().find(t => t.id === id); }
  save(t: { id?: string; name: string; body: string }): Template {
    const existing = t.id ? this.items.find(x => x.id === t.id) : undefined;
    if (existing) { existing.name = t.name; existing.body = t.body; }
    else this.items.push({ id: randomUUID(), name: t.name, body: t.body });
    this.persist();
    return (existing ?? this.items[this.items.length - 1]);
  }
  remove(id: string): void { this.items = this.items.filter(x => x.id !== id); this.persist(); }
  clear(): void { this.items = []; this.persist(); }
  private persist() { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(this.items, null, 2)); }
}

/** Built-in exporter: writes the rendered Markdown next to the recording. */
export const fileExporter: Exporter = {
  id: 'file', label: 'Markdown file (in recording folder)',
  async run(input) {
    const name = `export-${input.templateName.replace(/[^\w.-]+/g, '_')}.md`;
    const file = path.join(input.dir, name);
    fs.writeFileSync(file, input.markdown, 'utf8');
    return { message: `Saved ${name}`, file };
  },
};

export function renderExport(dir: string, template: Template) {
  const values = buildValues(dir);
  const markdown = renderTemplate(template.body, values);
  const html = `<!doctype html><meta charset="utf-8"><style>${PRINT_CSS}</style>${markdownToHtml(markdown)}`;
  return { title: values.title, templateName: template.name, markdown, html };
}
