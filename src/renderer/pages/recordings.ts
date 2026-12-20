import { api, on } from '../api.js';
import { h, icon, toast, guard, modal } from '../dom.js';
import { markdownToHtmlLite } from './mdlite.js';
import type { Recording, PluginInfo } from '../types.js';

type Pipe = { stage: string; state: string; pct: number; detail: string };
const pipes: Record<string, Record<string, Pipe>> = {};
let refresh: (() => void) | undefined;
on('pipeline', (p: Pipe & { dir: string }) => { (pipes[p.dir] ??= {})[p.stage] = p; refresh?.(); });
on('recording.finished', () => refresh?.());
on('recording.state', () => refresh?.());

const fmtDur = (ms: number) => new Date(ms ?? 0).toISOString().substr(11, 8);

export async function recordingsPage(into: HTMLElement) {
  const page = h('div', { class: 'page' });
  const listBox = h('div');
  const search = h('input', { placeholder: 'Search all transcripts and reports…', style: 'max-width:420px' }) as HTMLInputElement;
  const results = h('div');
  page.append(h('div', { class: 'row', style: 'margin-bottom:14px' }, h('h2', { style: 'margin:0' }, 'Recordings'), h('span', { class: 'grow' }),
    h('button', { class: 'ghost', onclick: () => guard(() => api.call('shell.open', { path: 'recordings' }).then(() => {})) }, 'Open folder')),
    h('div', { class: 'row' }, icon('search', 16), search), results, listBox);
  into.replaceChildren(page);

  const plugins: PluginInfo[] = await api.call('plugins.list').catch(() => []);
  const stages = plugins.filter(p => p.enabled && p.recordingStage).map(p => ({ plugin: p.id, ...p.recordingStage! }));
  let recs: Recording[] = [];

  let t: number | undefined;
  search.oninput = () => {
    clearTimeout(t);
    t = window.setTimeout(async () => {
      const q = search.value.trim();
      if (q.length < 2) { results.replaceChildren(); return; }
      const hits: any[] = await guard(() => api.call('recorder.search', { query: q })) ?? [];
      results.replaceChildren(h('div', { class: 'panel' }, h('h3', {}, `${hits.length} result(s)`),
        ...hits.map(x => h('div', { class: 'hit' }, h('div', { class: 'mute' }, `${x.channel || 'Recording'} · ${new Date(x.startedAt).toLocaleString()} · ${x.file}`),
          h('div', { class: 'text' }, x.snippet), h('button', { class: 'ghost tiny', onclick: () => view(x.dir, x.file, x.file) }, 'Open')))));
    }, 250);
  };

  const view = async (dir: string, file: string, title: string) => {
    const text: string = await guard(() => api.call('recorder.read', { dir, file })) ?? '';
    const { body } = modal(title, true);
    body.append(h('div', { class: 'md', innerHTML: markdownToHtmlLite(text) }),
      h('div', { class: 'row', style: 'margin-top:12px' }, h('button', { class: 'ghost', onclick: () => navigator.clipboard.writeText(text).then(() => toast('Copied')) }, 'Copy')));
  };

  const exportDialog = async (r: Recording) => {
    const [templates, exporters]: [any[], any[]] = await Promise.all([api.call('export.templates'), api.call('export.exporters')]);
    const { body, close } = modal('Export', true);
    const tsel = h('select', {}, ...templates.map(x => h('option', { value: x.id }, x.name))) as HTMLSelectElement;
    const esel = h('select', {}, ...exporters.map(x => h('option', { value: x.id }, x.label))) as HTMLSelectElement;
    const opts = h('div'); const desc = h('div', { class: 'hint' }); const vals: Record<string, string> = {};
    const drawOpts = () => {
      const e = exporters.find(x => x.id === esel.value); desc.textContent = e?.description ?? '';
      opts.replaceChildren(...(e?.fields ?? []).map((f: any) => {
        const i = h('input', { placeholder: f.placeholder ?? '', value: vals[f.key] ?? '' }) as HTMLInputElement; i.oninput = () => { vals[f.key] = i.value; };
        return h('div', {}, h('label', {}, f.label), i);
      }));
    };
    esel.onchange = drawOpts; drawOpts();
    const preview = h('pre', { class: 'codeblock', style: 'max-height:260px' });
    const showPreview = async () => { preview.textContent = await api.call('export.preview', { dir: r.dir, templateId: tsel.value }).catch((e: Error) => e.message); };
    tsel.onchange = () => void showPreview(); void showPreview();
    body.append(h('label', {}, 'Template'), h('div', { class: 'row' }, h('div', { class: 'grow' }, tsel), h('button', { class: 'ghost', onclick: () => { close(); templateEditor(); } }, 'Manage templates')),
      preview, h('label', {}, 'Send to'), esel, desc, opts,
      h('div', { style: 'margin-top:14px' }, h('button', { onclick: () => guard(async () => {
        const res = await api.call('export.run', { dir: r.dir, templateId: tsel.value, exporterId: esel.value, options: vals });
        toast(typeof res === 'string' && res ? res : 'Exported'); close();
      }) }, 'Export')));
  };

  const templateEditor = async () => {
    const templates: any[] = await api.call('export.templates');
    const { body } = modal('Export templates', true);
    const sel = h('select', {}, ...templates.map(t => h('option', { value: t.id }, t.name + (t.builtin ? ' (built-in)' : ''))), h('option', { value: '' }, '+ New template')) as HTMLSelectElement;
    const name = h('input', { placeholder: 'Template name' }) as HTMLInputElement;
    const text = h('textarea', { rows: 14, spellcheck: false, style: 'font-family:Consolas,monospace' }) as HTMLTextAreaElement;
    const load = () => { const t = templates.find(x => x.id === sel.value); name.value = t && !t.builtin ? t.name : (t ? t.name + ' copy' : ''); text.value = t?.body ?? ''; };
    sel.onchange = load; load();
    body.append(h('label', {}, 'Template'), sel, h('label', {}, 'Name'), name, h('label', {}, 'Markdown body'), text,
      h('div', { class: 'hint' }, 'Placeholders: {{title}} {{date}} {{duration}} {{speakers}} {{channel}} {{folder}} {{transcript}} {{report}}'),
      h('div', { class: 'row', style: 'margin-top:12px' },
        h('button', { onclick: () => guard(async () => {
          const cur = templates.find(x => x.id === sel.value);
          await api.call('export.saveTemplate', { id: cur && !cur.builtin && name.value === cur.name ? cur.id : undefined, name: name.value, body: text.value }); toast('Template saved');
        }) }, 'Save'),
        h('button', { class: 'danger', onclick: () => guard(async () => {
          const cur = templates.find(x => x.id === sel.value); if (!cur || cur.builtin) { toast('Built-in templates cannot be deleted', true); return; }
          await api.call('export.deleteTemplate', { id: cur.id }); toast('Deleted');
        }) }, 'Delete')));
  };

  const draw = () => {
    listBox.replaceChildren(...(recs.length ? recs.map(r => {
      const pp = pipes[r.dir] ?? {};
      const stageEls = stages.map(s => {
        const st = pp[s.id]; const has = r.files.includes(s.output); const ready = r.files.includes(s.needs) || s.needs === 'meeting.json';
        const run = st && st.state === 'running';
        return h('div', { class: 'stage' },
          h('div', { class: 'stage-head' }, h('b', {}, s.label),
            h('span', { class: 'tag ' + (st?.state === 'error' ? 'bad' : has || st?.state === 'done' ? 'ok' : '') }, run ? `${Math.round(st.pct)}%` : st?.state === 'error' ? 'error' : has ? 'ready' : 'not yet')),
          run ? h('div', { class: 'bar' }, h('i', { style: `width:${st.pct}%` })) : null,
          st?.detail ? h('div', { class: 'hint ' + (st.state === 'error' ? 'bad' : '') }, st.detail) : null,
          h('div', { class: 'row' },
            has ? h('button', { class: 'ghost tiny', onclick: () => view(r.dir, s.output, s.label) }, 'View') : null,
            h('button', { class: 'ghost tiny', disabled: !!run || !ready, onclick: () => guard(() => api.call(`${s.plugin}.${s.run.rpc}`, { dir: r.dir })) }, has ? 'Redo' : s.run.label)));
      });
      const deliver = pp['deliver'];
      return h('div', { class: 'panel rec' },
        h('div', { class: 'row' }, h('b', {}, r.channel || 'Recording'), r.live ? h('span', { class: 'tag bad' }, '● live') : null, r.recovered ? h('span', { class: 'tag' }, 'recovered after crash') : null,
          h('span', { class: 'grow' }), h('span', { class: 'mute' }, `${new Date(r.startedAt).toLocaleString()} · ${fmtDur(r.durationMs)}`)),
        h('div', { class: 'mute' }, 'Speakers: ' + (r.speakers.join(', ') || '—')),
        stageEls.length ? h('div', { class: 'stages' }, ...stageEls) : h('div', { class: 'hint' }, 'Install a transcription plugin in "Plugins & add-ons" to turn recordings into transcripts and reports.'),
        deliver ? h('div', { class: 'hint ' + (deliver.state === 'error' ? 'bad' : '') }, `Discord delivery: ${deliver.detail || deliver.state}`) : null,
        h('div', { class: 'row', style: 'margin-top:10px' },
          h('button', { class: 'ghost tiny', onclick: () => exportDialog(r) }, icon('download', 13), ' Export'),
          h('button', { class: 'ghost tiny', onclick: () => guard(() => api.call('shell.open', { path: r.dir }).then(() => {})) }, 'Open folder'),
          h('span', { class: 'grow' }),
          h('button', { class: 'ghost tiny', onclick: () => confirm('Delete this recording and all its files?') && guard(async () => { await api.call('recorder.delete', { dir: r.dir }); await load(); }) }, icon('trash', 13))));
    }) : [h('div', { class: 'mute' }, 'No recordings yet. Join a voice channel and press the record button.')]));
  };
  const load = async () => { recs = await guard(() => api.call('recorder.list')) ?? []; draw(); };
  refresh = () => { void load(); };
  await load();
}
