import { api, ui } from '../api.js';
import { h, toast, guard } from '../dom.js';

const readFile = (f: File) => new Promise<string>((res, rej) => {
  const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(f);
});
const DEFAULT_PRESENCE = { status: 'online', type: 'none', text: '', url: '' };

export async function applyPresence() {
  const p = await ui.get('presence', DEFAULT_PRESENCE);
  if (p && (p.text || p.status !== 'online')) api.call('discord.setPresence', p).catch(() => {});
}

export async function profilePage(into: HTMLElement) {
  const page = h('div', { class: 'page' }, h('h2', {}, 'Bot profile'));
  into.replaceChildren(page);
  const p = await guard(() => api.call('discord.getProfile'));
  const saved = await ui.get<typeof DEFAULT_PRESENCE>('presence', DEFAULT_PRESENCE);
  const opt = (v: string, l: string) => h('option', { value: v }, l);
  const status = h('select', {}, opt('online', '🟢 Online'), opt('idle', '🌙 Idle'), opt('dnd', '⛔ Do not disturb'), opt('invisible', '⚫ Invisible')) as HTMLSelectElement;
  const type = h('select', {}, opt('none', 'No activity'), opt('playing', 'Playing'), opt('listening', 'Listening to'), opt('watching', 'Watching'),
    opt('competing', 'Competing in'), opt('streaming', 'Streaming'), opt('custom', 'Custom status')) as HTMLSelectElement;
  const text = h('input', { placeholder: 'Activity text, e.g. "your meetings"' }) as HTMLInputElement;
  const url = h('input', { placeholder: 'Twitch/YouTube URL (streaming only)' }) as HTMLInputElement;
  status.value = saved.status; type.value = saved.type; text.value = saved.text; url.value = saved.url ?? '';
  page.append(h('div', { class: 'panel' }, h('h3', {}, 'Status & activity'),
    h('label', {}, 'Status'), status, h('label', {}, 'Activity'), type, h('label', {}, 'Text'), text, url,
    h('div', { style: 'margin-top:12px' }, h('button', { onclick: () => guard(async () => {
      const v = { status: status.value, type: type.value, text: text.value, url: url.value };
      await api.call('discord.setPresence', v); await ui.set('presence', v); toast('Presence updated');
    }) }, 'Apply')),
    h('div', { class: 'hint' }, 'Re-applied automatically each time you connect.')));

  if (!p) return;
  const name = h('input', { value: p.username }) as HTMLInputElement;
  const bio = h('textarea', { rows: 4, maxLength: 400, placeholder: 'About me (the bot\'s application description)' }) as HTMLTextAreaElement;
  bio.value = p.description;
  const avatarImg = h('img', { src: p.avatar, style: 'width:72px;height:72px;border-radius:50%;object-fit:cover' }) as HTMLImageElement;
  const bannerImg = h('img', { src: p.banner, style: 'width:100%;max-width:360px;height:100px;object-fit:cover;border-radius:6px;background:#1e1f22' }) as HTMLImageElement;
  let avatar: string | null | undefined, banner: string | null | undefined;
  const pick = (cb: (d: string) => void) => h('input', { type: 'file', accept: 'image/png,image/jpeg,image/gif', onchange: async (e: Event) => {
    const f = (e.target as HTMLInputElement).files?.[0]; if (f) cb(await readFile(f));
  } });
  page.append(h('div', { class: 'panel' }, h('h3', {}, 'Profile'),
    h('label', {}, 'Avatar'), avatarImg, pick(d => { avatar = d; avatarImg.src = d; }),
    h('label', {}, 'Banner'), bannerImg, pick(d => { banner = d; bannerImg.src = d; }),
    h('button', { class: 'ghost', style: 'margin-top:6px', onclick: () => { banner = null; bannerImg.removeAttribute('src'); } }, 'Remove banner'),
    h('label', {}, 'Username'), name, h('label', {}, 'About me'), bio,
    h('div', { style: 'margin-top:12px' }, h('button', { onclick: () => guard(async () => {
      const r = await api.call('discord.setProfile', { username: name.value !== p.username ? name.value : undefined, avatar, banner, description: bio.value });
      const bad = Object.entries(r).filter(([, v]) => v !== 'ok').map(([k, v]) => `${k}: ${v}`);
      toast(bad.length ? bad.join(' | ') : 'Profile saved', bad.length > 0);
    }) }, 'Save profile')),
    h('div', { class: 'hint' }, 'Discord limits what bots can change: username ~2×/hour, avatar/banner are rate-limited, and bots cannot set pronouns, a custom accent colour or badges via the API.')));
}
