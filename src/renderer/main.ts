import { api, startEvents, on, ui } from './api.js';
import { h, icon, toast, guard } from './dom.js';
import { state } from './state.js';
import { initVoiceEvents } from './voice.js';
import { serversPage } from './pages/servers.js';
import { recordingsPage } from './pages/recordings.js';
import { profilePage, applyPresence } from './pages/profile.js';
import { pluginsPage } from './pages/plugins.js';
import { settingsPage } from './pages/settings.js';
import type { Conn, BotInfo } from './types.js';

const root = document.getElementById('app')!;
startEvents(); initVoiceEvents();
let banner: HTMLElement | undefined;
on('update.state', (s: any) => {
  banner?.remove(); banner = undefined;
  if (!['available', 'downloading', 'ready'].includes(s.status)) return;
  banner = h('div', { class: 'update-banner' },
    s.status === 'available' ? `BotLens ${s.version} is available.` : s.status === 'downloading' ? `Downloading update… ${s.percent ?? 0}%` : `BotLens ${s.version} is ready to install.`,
    s.status === 'available' ? h('button', { onclick: () => guard(() => api.call('update.download')) }, 'Download') : '',
    s.status === 'ready' ? h('button', { onclick: () => api.call('update.install') }, 'Restart & update') : '',
    h('button', { class: 'ghost', onclick: () => banner?.remove() }, 'Later'));
  document.body.append(banner);
});
on('plugin.error', p => toast(`${p.plugin}: ${p.message}`, true));

async function showLogin() {
  const saved: Conn[] = await api.call('connections.list', { kind: 'discord-bot' });
  const sel = h('select') as HTMLSelectElement;
  sel.append(h('option', { value: '' }, '+ New token'));
  for (const c of saved) sel.append(h('option', { value: c.id }, c.config.botName ? `${c.name} (${c.config.botName})` : c.name));
  if (saved.length) sel.value = saved[0].id;
  const token = h('input', { type: 'password', placeholder: 'Bot token', autocomplete: 'off' }) as HTMLInputElement;
  const save = h('input', { type: 'checkbox' }) as HTMLInputElement;
  const name = h('input', { placeholder: 'Connection name (e.g. My server bot)' }) as HTMLInputElement;
  const err = h('div', { class: 'err' });
  const btn = h('button', { class: 'wide' }, 'Connect') as HTMLButtonElement;
  const nameBox = h('div', {}, h('label', {}, 'Name'), name);
  const newBox = h('div', {}, h('label', {}, 'Token'), token, h('label', { class: 'check' }, save, 'Save this token (encrypted by the OS)'), nameBox);
  const refresh = () => { newBox.style.display = sel.value ? 'none' : ''; nameBox.style.display = save.checked ? '' : 'none'; };
  sel.onchange = save.onchange = refresh; refresh();
  token.onkeydown = e => { if (e.key === 'Enter') btn.click(); };
  btn.onclick = async () => {
    err.textContent = ''; btn.disabled = true; btn.textContent = 'Connecting…';
    try {
      const isNew = !sel.value;
      const info: BotInfo = await api.call('discord.connect', isNew ? { token: token.value } : { connectionId: sel.value });
      if (isNew && save.checked) await api.call('connections.create', { kind: 'discord-bot', name: name.value || info.username, secret: token.value, config: { botName: info.username } });
      else if (!isNew) await api.call('connections.update', { id: sel.value, config: { botName: info.username } });
      token.value = '';
      showApp(info);
    } catch (e) { err.textContent = String((e as Error).message); btn.disabled = false; btn.textContent = 'Connect'; }
  };
  root.replaceChildren(h('div', { class: 'login' },
    h('div', { class: 'login-art' }, h('div', { class: 'logo big' }, icon('bot', 34)), h('h1', {}, 'BotLens'),
      h('p', {}, 'See Discord through your bot. Join voice, record meetings, get reports.'),
      h('ul', {}, h('li', {}, 'Voice receive with end-to-end encryption (DAVE)'), h('li', {}, 'Per-speaker recordings'), h('li', {}, 'Everything else is an optional plugin'))),
    h('div', { class: 'login-form' }, h('h2', {}, 'Connect your bot'), h('label', {}, 'Connection'), sel, newBox,
      h('div', { style: 'margin-top:18px' }, btn), err, h('div', { class: 'hint' }, 'The token never leaves this computer except to Discord.'))));
}

function showApp(bot: BotInfo) {
  state.bot = bot;
  const content = h('div', { class: 'body' });
  const navBtns: Record<string, HTMLElement> = {};
  const go = (p: typeof state.page) => {
    state.page = p;
    for (const [k, b] of Object.entries(navBtns)) b.classList.toggle('active', k === p);
    if (p === 'servers') void serversPage(content);
    if (p === 'recordings') void recordingsPage(content);
    if (p === 'profile') void profilePage(content);
    if (p === 'plugins') void pluginsPage(content);
    if (p === 'settings') void settingsPage(content, () => void showLogin());
  };
  const rail = h('nav', { class: 'rail' }, h('div', { class: 'logo' }, icon('bot', 22)));
  for (const [k, label, ic] of [['servers', 'Servers', 'server'], ['recordings', 'Recordings', 'disc'], ['profile', 'Bot profile', 'user'],
    ['plugins', 'Plugins & add-ons', 'pkg'], ['settings', 'Settings', 'sliders']] as const) {
    navBtns[k] = h('button', { class: 'rail-btn', title: label, onclick: () => go(k) }, icon(ic, 20), h('span', {}, label));
    rail.append(navBtns[k]);
  }
  rail.append(h('div', { class: 'grow' }), h('div', { class: 'me', title: `Logged in as ${bot.username}` }, h('img', { src: bot.avatar }), h('b', {}, bot.username)),
    h('button', { class: 'rail-btn', title: 'Disconnect', onclick: () => guard(async () => { await api.call('discord.disconnect'); await showLogin(); }) }, icon('logout', 20), h('span', {}, 'Disconnect')));
  root.replaceChildren(h('div', { class: 'shell' }, rail, content));
  go('servers');
  void applyPresence();
}

void ui; // preferences helper is used by pages
void showLogin();
