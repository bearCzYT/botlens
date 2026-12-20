import { api, ui } from '../api.js';
import { h, icon, toast, guard } from '../dom.js';
import { newConnectionDialog } from '../connForm.js';

import { on } from '../api.js';

export async function settingsPage(into: HTMLElement, onWipe: () => void) {
  const page = h('div', { class: 'page' }, h('h2', {}, 'Settings & stored data'));
  into.replaceChildren(page);
  const draw = async () => {
    const o = await api.call('settings.overview');
    const kinds: any[] = await api.call('connections.kinds').catch(() => []);
    const label = (k: string) => (k === 'discord-bot' ? 'Discord bot' : kinds.find(x => x.kind === k)?.label ?? k);
    const reg = h('input', { value: o.registry }) as HTMLInputElement;
    const upd = await api.call('update.state');
    const auto = h('input', { type: 'checkbox', checked: await ui.get('autoCheckUpdates', true), onchange: () => ui.set('autoCheckUpdates', auto.checked) }) as HTMLInputElement;
    page.replaceChildren(h('h2', {}, 'Settings & stored data'),
      h('div', { class: 'panel' }, h('h3', {}, 'Updates'), h('div', { class: 'mute' }, `Version ${upd.current}`),
        upd.status === 'unsupported' ? h('div', { class: 'hint' }, 'Self-update works with the installer version. The portable exe and dev runs: download new releases from GitHub.') : h('div', {},
          h('label', { class: 'check' }, auto, 'Check for updates on start (nothing is downloaded until you press Download)'),
          h('div', { style: 'margin-top:8px' }, h('button', { class: 'ghost', onclick: () => guard(async () => { const s = await api.call('update.check'); toast(s.status === 'none' ? 'You are up to date' : s.status === 'available' ? `Version ${s.version} is available` : s.status); }) }, 'Check now')))),
      h('div', { class: 'panel' }, h('h3', {}, 'Connections'),
        h('div', { class: 'hint' }, 'Every bot token and API key BotLens stores. Secrets are encrypted by the OS and never shown here.'),
        o.connections.length ? h('table', {}, h('tr', {}, ...['Name', 'Type', 'Secret', ''].map(x => h('th', {}, x))),
          ...o.connections.map((c: any) => h('tr', {}, h('td', {}, c.name), h('td', {}, label(c.kind)), h('td', {}, c.hasSecret ? '🔒 stored' : '—'),
            h('td', {}, h('button', { class: 'ghost tiny', onclick: () => confirm(`Delete connection "${c.name}"?`) && guard(async () => { await api.call('connections.remove', { id: c.id }); await draw(); }) }, icon('trash', 13)))))) : h('div', { class: 'mute' }, 'Nothing stored.'),
        h('div', { class: 'row', style: 'margin-top:10px' }, ...kinds.map(k => h('button', { class: 'ghost tiny', onclick: () => newConnectionDialog(k.kind, () => void draw()) }, `+ ${k.label}`)))),
      h('div', { class: 'panel' }, h('h3', {}, 'Plugins'), o.plugins.map((p: any) => h('div', {}, `${p.name} v${p.version} – ${p.enabled ? 'enabled' : 'disabled'}${p.builtin ? ' (built-in)' : ''}`))),
      h('div', { class: 'panel' }, h('h3', {}, 'Plugin catalogue'),
        h('div', { class: 'hint' }, 'URL (https) or a local folder containing registry.json. Leave as is unless you host your own catalogue.'), reg,
        h('div', { style: 'margin-top:8px' }, h('button', { class: 'ghost', onclick: () => guard(async () => { await ui.set('registry', reg.value.trim()); toast('Saved'); }) }, 'Save'))),
      h('div', { class: 'panel' }, h('h3', {}, 'Where things are'),
        h('div', { class: 'mute' }, `Recordings & exports: ${o.outputDir}`), h('div', { class: 'mute' }, `App data: ${o.dataDir}`),
        h('div', { style: 'margin-top:8px' }, h('button', { class: 'ghost', onclick: () => api.call('shell.open', { path: o.outputDir }) }, 'Open recordings folder'))),
      h('div', { class: 'panel' }, h('h3', {}, 'Delete everything'),
        h('div', { class: 'hint' }, 'Removes all connections, tokens, plugin settings, templates and preferences. Recordings on disk and installed plugin files are kept.'),
        h('button', { class: 'danger', style: 'margin-top:8px', onclick: () => confirm('Delete ALL stored connections, tokens and settings?') && guard(async () => { await api.call('discord.disconnect').catch(() => {}); await api.call('settings.wipe'); toast('Everything deleted'); onWipe(); }) }, 'Delete all stored data')));
  };
  await draw();
}
