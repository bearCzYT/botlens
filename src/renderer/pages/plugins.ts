import { api } from '../api.js';
import { h, icon, toast, guard } from '../dom.js';
import { newConnectionDialog } from '../connForm.js';
import type { PluginInfo, SettingField, Conn } from '../types.js';

async function fieldEl(p: PluginInfo, f: SettingField, value: any, save: (v: any) => void): Promise<HTMLElement> {
  const hint = 'hint' in f && f.hint ? h('div', { class: 'hint' }, f.hint) : null;
  if (f.type === 'boolean') {
    const c = h('input', { type: 'checkbox', checked: !!value, onchange: () => save(c.checked) }) as HTMLInputElement;
    return h('div', {}, h('label', { class: 'check' }, c, f.label), hint);
  }
  if (f.type === 'text') {
    const i = h('input', { value: value ?? '', placeholder: f.placeholder ?? '', onchange: () => save(i.value) }) as HTMLInputElement;
    return h('div', {}, h('label', {}, f.label), i, hint);
  }
  if (f.type === 'select') {
    const s = h('select', { onchange: () => save(s.value) }, ...f.options.map(o => h('option', { value: o.value }, o.label))) as HTMLSelectElement;
    s.value = value ?? f.default ?? ''; return h('div', {}, h('label', {}, f.label), s, hint);
  }
  if (f.type === 'connection') {
    const list: Conn[] = await api.call('connections.list', { kind: f.kind });
    const s = h('select', { onchange: () => save(s.value) }, h('option', { value: '' }, '— none —'), ...list.map(c => h('option', { value: c.id }, c.name))) as HTMLSelectElement;
    s.value = value ?? '';
    return h('div', {}, h('label', {}, f.label), h('div', { class: 'row' }, h('div', { class: 'grow' }, s),
      h('button', { class: 'ghost', onclick: () => newConnectionDialog(f.kind, c => { s.append(h('option', { value: c.id }, c.name)); s.value = c.id; save(c.id); }) }, '+ New')), hint);
  }
  // discord-channel
  const guilds: any[] = await api.call('discord.guilds').catch(() => []);
  const s = h('select', { onchange: () => save(s.value) }, h('option', { value: '' }, '— don\'t post —')) as HTMLSelectElement;
  for (const g of guilds) {
    const og = h('optgroup', { label: g.name } as any);
    for (const c of g.channels.filter((x: any) => x.type === 'text')) og.append(h('option', { value: c.id }, '#' + c.name));
    s.append(og);
  }
  s.value = value ?? ''; return h('div', {}, h('label', {}, f.label), s, hint);
}

export async function pluginsPage(into: HTMLElement) {
  const page = h('div', { class: 'page' }, h('h2', {}, 'Plugins & add-ons'));
  into.replaceChildren(page);
  const intro = h('div', { class: 'hint', style: 'margin-bottom:14px;max-width:800px' },
    'BotLens ships only the core (Discord + recorder). Everything else is downloaded from the plugin catalogue when you choose it, and every file is verified with SHA-256 before it runs.');
  const installed = h('div'); const catalogue = h('div');
  page.append(intro, h('h3', {}, 'Installed'), installed, h('h3', { style: 'margin-top:26px' }, 'Catalogue'), catalogue);

  const render = async () => {
    const [list, cat]: [PluginInfo[], any] = await Promise.all([api.call('plugins.list'), api.call('plugins.catalogue')]);
    const cards: HTMLElement[] = [];
    for (const p of list) {
      const body = h('div', { class: 'panel plug' });
      body.append(h('div', { class: 'row' }, h('b', {}, p.name), h('span', { class: 'tag' }, 'v' + p.version), p.builtin ? h('span', { class: 'tag' }, 'built-in') : null,
        p.tampered ? h('span', { class: 'tag bad' }, 'files modified – blocked') : null, p.untrusted ? h('span', { class: 'tag warn' }, 'untrusted') : null,
        h('span', { class: 'grow' }),
        p.builtin ? null : h('label', { class: 'check', style: 'margin:0' }, h('input', { type: 'checkbox', checked: p.enabled, disabled: p.tampered, onchange: (e: Event) =>
          guard(async () => { await api.call('plugins.setEnabled', { id: p.id, on: (e.target as HTMLInputElement).checked }); await render(); }) }), 'Enabled')),
        h('div', { class: 'mute' }, p.description ?? ''), p.error ? h('div', { class: 'err' }, p.error) : "",
        ...(p.dependsOn ?? []).filter(d => !list.find(x => x.id === d && x.enabled)).map(d => h('div', { class: 'hint bad' }, `Needs the "${d}" plugin installed and enabled.`)));
      if (p.untrusted) body.append(h('div', { class: 'hint' }, 'This plugin was copied in by hand, not installed from the catalogue. It can read your recordings and secrets it is given. Only trust code you have reviewed.'),
        h('button', { class: 'ghost tiny', onclick: () => confirm(`Trust and allow "${p.name}" to run?`) && guard(async () => { await api.call('plugins.trust', { id: p.id }); await render(); }) }, 'Trust this plugin'));
      if (p.enabled && p.ui) {
        const settings = await api.call('plugins.settings.get', { id: p.id }).catch(() => ({}));
        for (const f of p.ui.settings ?? []) body.append(await fieldEl(p, f, settings[f.key], v => guard(async () => { await api.call('plugins.settings.set', { id: p.id, patch: { [f.key]: v } }); })));
        if (p.ui.statusRpc) {
          const st = h('div', { class: 'hint' }, 'Status: …'); body.append(st);
          api.call('plugins.status', { id: p.id }).then(s => { st.textContent = 'Status: ' + (typeof s === 'string' ? s : s?.text ?? JSON.stringify(s)); }).catch(() => { st.textContent = ''; });
        }
        if (p.ui.actions?.length) body.append(h('div', { class: 'row', style: 'margin-top:10px' }, ...p.ui.actions.map(a => h('button', { class: a.danger ? 'danger' : 'ghost',
          onclick: () => { if (a.confirm && !confirm(a.confirm)) return; void guard(async () => { const r = await api.call(`${p.id}.${a.rpc}`); toast(typeof r === 'string' ? r : `${a.label}: done`); await render(); }); } }, a.label))));
      }
      if (p.external) body.append(h('div', { class: 'row', style: 'margin-top:10px' }, h('span', { class: 'grow' }),
        h('button', { class: 'ghost tiny', onclick: () => confirm(`Remove "${p.name}" and its settings?`) && guard(async () => { await api.call('plugins.uninstall', { id: p.id }); await render(); }) }, icon('trash', 13), ' Uninstall')));
      cards.push(body);
    }
    installed.replaceChildren(...cards);

    const have = new Set(list.map(p => p.id));
    const avail = (cat.plugins ?? []).filter((p: any) => !have.has(p.id));
    catalogue.replaceChildren(
      h('div', { class: 'hint' }, `Source: ${cat.source}`),
      cat.error ? h('div', { class: 'err' }, `Could not load the catalogue: ${cat.error}`) : "",
      ...avail.map((p: any) => h('div', { class: 'panel plug' }, h('div', { class: 'row' }, h('b', {}, p.name), h('span', { class: 'tag' }, 'v' + p.version), h('span', { class: 'grow' }),
        h('button', { disabled: p.incompatible, onclick: (e: Event) => {
          if (!confirm(`Download "${p.name}" (${p.files?.length ?? '?'} files) from\n${cat.source}\nand verify its checksums?`)) return;
          const b = e.currentTarget as HTMLButtonElement; b.disabled = true; b.textContent = 'Installing…';
          void guard(async () => { await api.call('plugins.install', { id: p.id }); await api.call('plugins.setEnabled', { id: p.id, on: true }); toast(`${p.name} installed`); }).finally(() => render());
        } }, icon('download', 15), p.incompatible ? ' Needs newer BotLens' : ' Install')),
        h('div', { class: 'mute' }, p.description))),
      !avail.length && !cat.error ? h('div', { class: 'mute' }, 'Everything in the catalogue is installed.') : "");
  };
  await render();
}
