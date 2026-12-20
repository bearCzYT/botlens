import { api } from './api.js';
import { h, guard, toast, modal } from './dom.js';
import type { Conn, KindDef } from './types.js';

/** Dialog to create a connection of a plugin-defined kind (fields and presets come from the plugin manifest). */
export async function newConnectionDialog(kind: string, onDone?: (c: Conn) => void) {
  const kinds: KindDef[] = await api.call('connections.kinds');
  const def = kinds.find(k => k.kind === kind);
  if (!def) { toast('This connection type needs its plugin to be enabled', true); return; }
  const { body, close } = modal(`New ${def.label} connection`);
  const name = h('input', { placeholder: 'Connection name' }) as HTMLInputElement;
  const inputs: Record<string, HTMLInputElement> = {};
  const fields = h('div');
  for (const f of def.fields) {
    const i = h('input', { placeholder: f.placeholder ?? '', type: f.secret ? 'password' : 'text', autocomplete: 'off' }) as HTMLInputElement;
    inputs[f.key] = i; fields.append(h('label', {}, f.label + (f.optional ? ' (optional)' : '')), i);
  }
  const note = h('div', { class: 'hint' });
  body.append(h('label', {}, 'Name'), name);
  if (def.presets?.length) {
    const sel = h('select', {}, h('option', { value: '' }, 'Choose a provider…'), ...def.presets.map(p => h('option', { value: p.id }, p.label))) as HTMLSelectElement;
    sel.onchange = () => {
      const p = def.presets!.find(x => x.id === sel.value); if (!p) return;
      for (const [k, v] of Object.entries(p.values)) if (inputs[k]) inputs[k].value = v;
      if (!name.value) name.value = p.label; note.textContent = p.note ?? '';
    };
    body.append(h('label', {}, 'Provider preset'), sel, note);
  }
  body.append(fields, h('div', { style: 'margin-top:14px' }, h('button', { onclick: () => guard(async () => {
    const config: Record<string, string> = {}; let secret: string | undefined;
    for (const f of def.fields) { const v = inputs[f.key].value.trim(); if (f.secret) secret = v || undefined; else if (v) config[f.key] = v; }
    const c = await api.call('connections.create', { kind, name: name.value || def.label, config, secret });
    close(); onDone?.(c);
  }) }, 'Save connection'), h('div', { class: 'hint' }, 'Secrets are encrypted with the OS and never shown again.')));
  name.focus();
}
