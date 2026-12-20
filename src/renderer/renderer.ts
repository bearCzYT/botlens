// Renderer: plain TS (no bundler). Everything lives in one IIFE to avoid globals.
(() => {
  type Conn = { id: string; kind: string; name: string; config: Record<string, string>; hasSecret: boolean };
  let api = (window as any).botlens as {
    call(name: string, args?: unknown): Promise<any>;
    onEvent(fn: (e: string, p: any) => void): void;
  };
  const root = document.getElementById('app')!;
  const listeners: Record<string, ((p: any) => void)[]> = {};
  const on = (e: string, f: (p: any) => void) => (listeners[e] ??= []).push(f);
  api.onEvent((e, p) => (listeners[e] ?? []).forEach(f => f(p)));

  function h(tag: string, props: Record<string, any> = {}, ...kids: (Node | string | null | undefined)[]): HTMLElement {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k.startsWith('data-')) el.setAttribute(k, v);
      else if (v !== undefined && v !== false) (el as any)[k] = v;
    }
    for (const kid of kids) if (kid != null) el.append(kid);
    return el;
  }

  // Static, trusted SVG icon paths (24x24, stroke based).
  const ICONS: Record<string, string> = {
    bot: '<rect x="3" y="8" width="18" height="12" rx="3"/><path d="M12 8V4"/><circle cx="12" cy="3" r="1"/><circle cx="8.5" cy="14" r="1"/><circle cx="15.5" cy="14" r="1"/>',
    hash: '<line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/>',
    volume: '<polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>',
    mic: '<path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/>',
    headphones: '<path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3zM3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z"/>',
    rec: '<circle cx="12" cy="12" r="8"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
    send: '<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
    pkg: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>',
    sliders: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
    disc: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/>',
    server: '<rect x="2" y="2" width="20" height="8" rx="2"/><rect x="2" y="14" width="20" height="8" rx="2"/><line x1="6" y1="6" x2="6.01" y2="6"/><line x1="6" y1="18" x2="6.01" y2="18"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
    chevron: '<polyline points="6 9 12 15 18 9"/>',
  };
  const icon = (name: string, size = 18) => h('span', {
    class: 'ico', innerHTML: `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] ?? ''}</svg>`,
  });

  function toast(msg: string, bad = false) {
    const t = h('div', { class: 'toast' + (bad ? ' bad' : '') }, msg);
    document.body.append(t);
    setTimeout(() => t.remove(), bad ? 7000 : 3500);
  }
  const guard = async <T>(f: () => Promise<T>): Promise<T | undefined> => {
    try { return await f(); } catch (e) { toast(String((e as Error).message), true); }
  };
  on('plugin.error', p => toast(`${p.plugin}: ${p.message}`, true));

  /* ---------------- login ---------------- */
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
    const newBox = h('div', {}, h('label', {}, 'Token'), token,
      h('label', { class: 'check' }, save, 'Save this token (encrypted by the OS)'), nameBox);
    const refresh = () => {
      newBox.style.display = sel.value ? 'none' : '';
      nameBox.style.display = save.checked ? '' : 'none';
    };
    sel.onchange = save.onchange = refresh; refresh();
    token.onkeydown = e => { if (e.key === 'Enter') btn.click(); };
    btn.onclick = async () => {
      err.textContent = ''; btn.disabled = true; btn.textContent = 'Connecting…';
      try {
        const isNew = !sel.value;
        const info = await api.call('discord.connect', isNew ? { token: token.value } : { connectionId: sel.value });
        if (isNew && save.checked) {
          await api.call('connections.create', {
            kind: 'discord-bot', name: name.value || info.username, secret: token.value, config: { botName: info.username },
          });
        } else if (!isNew) {
          await api.call('connections.update', { id: sel.value, config: { botName: info.username } });
        }
        token.value = '';
        showApp(info);
      } catch (e) {
        err.textContent = String((e as Error).message);
        btn.disabled = false; btn.textContent = 'Connect';
      }
    };
    root.replaceChildren(h('div', { class: 'login' },
      h('div', { class: 'login-art' }, h('div', { class: 'logo big' }, icon('bot', 34)), h('h1', {}, 'BotLens'),
        h('p', {}, 'See Discord through your bot. Join voice, record meetings, get reports.'),
        h('ul', {}, h('li', {}, 'Voice receive with end-to-end encryption (DAVE)'), h('li', {}, 'Per-speaker recordings & transcripts'),
          h('li', {}, 'Plugins and connections for any LLM'))),
      h('div', { class: 'login-form' }, h('h2', {}, 'Connect your bot'),
        h('label', {}, 'Connection'), sel, newBox, h('div', { style: 'margin-top:18px' }, btn), err,
        h('div', { class: 'hint' }, 'The token never leaves this computer except to Discord.'))));
  }

  /* ---------------- app shell ---------------- */
  let page: 'servers' | 'recordings' | 'profile' | 'plugins' | 'settings' = 'servers';
  let botInfo = { id: '', username: '', avatar: '', messageContent: true };
  function showApp(bot: typeof botInfo) {
    botInfo = bot;
    const content = h('div', { class: 'body' });
    const navBtns: Record<string, HTMLElement> = {};
    const go = (p: typeof page) => {
      page = p;
      for (const [k, b] of Object.entries(navBtns)) b.classList.toggle('active', k === p);
      if (p === 'servers') serversPage(content);
      if (p === 'recordings') recordingsPage(content);
      if (p === 'profile') profilePage(content);
      if (p === 'plugins') pluginsPage(content);
      if (p === 'settings') settingsPage(content);
    };
    const rail = h('nav', { class: 'rail' }, h('div', { class: 'logo' }, icon('bot', 22)));
    for (const [k, label, ic] of [['servers', 'Servers', 'server'], ['recordings', 'Recordings', 'disc'], ['profile', 'Bot profile', 'user'],
      ['plugins', 'Plugins & add-ons', 'pkg'], ['settings', 'Settings', 'sliders']] as const) {
      navBtns[k] = h('button', { class: 'rail-btn', title: label, onclick: () => go(k) }, icon(ic, 20), h('span', {}, label));
      rail.append(navBtns[k]);
    }
    rail.append(h('div', { class: 'grow' }),
      h('div', { class: 'me', title: `Logged in as ${bot.username}` }, h('img', { src: bot.avatar }), h('b', {}, bot.username)),
      h('button', { class: 'rail-btn', title: 'Disconnect', onclick: async () => { await api.call('discord.disconnect'); showLogin(); } }, icon('logout', 20), h('span', {}, 'Disconnect')));
    root.replaceChildren(h('div', { class: 'shell' }, rail, content));
    go('servers');
    pushConfig();
    applyPresence();
  }

  /* ---------------- bot profile & presence ---------------- */
  const readFile = (f: File) => new Promise<string>((res, rej) => {
    const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(r.error); r.readAsDataURL(f);
  });
  function applyPresence() {
    const raw = localStorage.getItem('botlens.presence');
    if (raw) api.call('discord.setPresence', JSON.parse(raw)).catch(() => {});
  }

  async function profilePage(into: HTMLElement) {
    const page = h('div', { class: 'page' }, h('h2', {}, 'Bot profile'));
    into.replaceChildren(page);
    const p = await guard(() => api.call('discord.getProfile'));
    const saved = JSON.parse(localStorage.getItem('botlens.presence') ?? '{"status":"online","type":"none","text":""}');
    const opt = (v: string, l: string) => h('option', { value: v }, l);
    const status = h('select', {}, opt('online', '🟢 Online'), opt('idle', '🌙 Idle'), opt('dnd', '⛔ Do not disturb'), opt('invisible', '⚫ Invisible')) as HTMLSelectElement;
    const type = h('select', {}, opt('none', 'No activity'), opt('playing', 'Playing'), opt('listening', 'Listening to'),
      opt('watching', 'Watching'), opt('competing', 'Competing in'), opt('streaming', 'Streaming'), opt('custom', 'Custom status')) as HTMLSelectElement;
    const text = h('input', { placeholder: 'Activity text, e.g. "your meetings"' }) as HTMLInputElement;
    const url = h('input', { placeholder: 'Twitch/YouTube URL (streaming only)' }) as HTMLInputElement;
    status.value = saved.status; type.value = saved.type; text.value = saved.text; url.value = saved.url ?? '';
    page.append(h('div', { class: 'panel' }, h('h3', {}, 'Status & activity'),
      h('label', {}, 'Status'), status, h('label', {}, 'Activity'), type, h('label', {}, 'Text'), text, url,
      h('div', { style: 'margin-top:12px' }, h('button', { onclick: () => guard(async () => {
        const v = { status: status.value, type: type.value, text: text.value, url: url.value };
        await api.call('discord.setPresence', v); localStorage.setItem('botlens.presence', JSON.stringify(v)); toast('Presence updated');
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
        const r = await api.call('discord.setProfile', {
          username: name.value !== p.username ? name.value : undefined, avatar, banner, description: bio.value,
        });
        const bad = Object.entries(r).filter(([, v]) => v !== 'ok').map(([k, v]) => `${k}: ${v}`);
        toast(bad.length ? bad.join(' | ') : 'Profile saved', bad.length > 0);
      }) }, 'Save profile')),
      h('div', { class: 'hint' }, 'Discord limits what bots can change: username ~2×/hour, avatar/banner are rate-limited, and bots cannot set pronouns, a custom accent colour or badges via the API. Banner needs the bot to have one available.')));
  }

  /* ---------------- message rendering ---------------- */
  type Maps = {
    users: Record<string, string>;
    channels: Record<string, { name: string; voice: boolean }>;
    roles: Record<string, { name: string; color: string }>;
  };
  type Msg = {
    id: string; channelId: string; authorId: string; author: string; color: string; bot: boolean; avatar: string; content: string;
    attachments: { name: string; url: string; type: string; size: number }[];
    embeds: { title: string; description: string; url: string; color: string; image: string }[];
    at: number; edited: boolean;
  } & Maps;

  let goChannel: (id: string) => void = () => {};
  let insertIntoComposer: (text: string) => void = () => {};
  const knownUsers = new Map<string, string>(); // lowercase display name -> id

  function fmtTimestamp(unix: number, style: string): string {
    const d = new Date(unix * 1000);
    const o = (x: Intl.DateTimeFormatOptions) => d.toLocaleString(undefined, x);
    switch (style) {
      case 't': return o({ timeStyle: 'short' });
      case 'T': return o({ timeStyle: 'medium' });
      case 'd': return o({ dateStyle: 'short' });
      case 'D': return o({ dateStyle: 'long' });
      case 'F': return o({ dateStyle: 'full', timeStyle: 'short' });
      case 'R': {
        const s = Math.round((d.getTime() - Date.now()) / 1000);
        const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
        for (const [u, n] of [['year', 31536000], ['month', 2592000], ['day', 86400], ['hour', 3600], ['minute', 60]] as const)
          if (Math.abs(s) >= n) return rtf.format(Math.round(s / n), u);
        return rtf.format(s, 'second');
      }
      default: return o({ dateStyle: 'long', timeStyle: 'short' });
    }
  }

  const INLINE = /(<@!?\d+>|<@&\d+>|<#\d+>|<a?:\w+:\d+>|<t:\d+(?::[tTdDfFR])?>|https?:\/\/[^\s<>]+|`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\*[^*\n]+\*|_[^_\n]+_|@everyone|@here)/g;

  function inline(text: string, m: Maps, into: Node) {
    let last = 0;
    for (const x of text.matchAll(INLINE)) {
      const i = x.index ?? 0, t = x[0];
      if (i > last) into.appendChild(document.createTextNode(text.slice(last, i)));
      last = i + t.length;
      let mm: RegExpMatchArray | null;
      if ((mm = t.match(/^<@!?(\d+)>$/))) {
        const id = mm[1], name = m.users[id] ?? 'unknown-user';
        into.appendChild(h('span', { class: 'mention user', title: 'Click to mention', onclick: () => insertIntoComposer(`<@${id}> `) }, '@' + name));
      } else if ((mm = t.match(/^<@&(\d+)>$/))) {
        const r = m.roles[mm[1]];
        into.appendChild(h('span', { class: 'mention role', style: r?.color ? `color:${r.color};background:${r.color}22` : '' }, '@' + (r?.name ?? 'unknown-role')));
      } else if ((mm = t.match(/^<#(\d+)>$/))) {
        const id = mm[1], c = m.channels[id];
        into.appendChild(h('a', { class: 'mention channel', href: '#', title: 'Open channel', onclick: (e: Event) => { e.preventDefault(); goChannel(id); } },
          icon(c?.voice ? 'volume' : 'hash', 13), c?.name ?? 'unknown-channel'));
      } else if ((mm = t.match(/^<(a?):\w+:(\d+)>$/))) {
        into.appendChild(h('img', { class: 'emoji', src: `https://cdn.discordapp.com/emojis/${mm[2]}.${mm[1] ? 'gif' : 'webp'}?size=48`, alt: ':emoji:' }));
      } else if ((mm = t.match(/^<t:(\d+)(?::([tTdDfFR]))?>$/))) {
        into.appendChild(h('span', { class: 'mention ts' }, fmtTimestamp(Number(mm[1]), mm[2] ?? 'f')));
      } else if (t === '@everyone' || t === '@here') {
        into.appendChild(h('span', { class: 'mention role' }, t));
      } else if (t.startsWith('http')) {
        const url = t.replace(/[.,;:!?)\]]+$/, ''), rest = t.slice(url.length);
        into.appendChild(h('a', { class: 'link', href: url, title: url, onclick: (e: Event) => { e.preventDefault(); api.call('shell.openExternal', { url }).catch(() => {}); } }, url));
        if (rest) into.appendChild(document.createTextNode(rest));
      } else if (t.startsWith('`')) {
        into.appendChild(h('code', {}, t.slice(1, -1)));
      } else {
        const wrap = t.startsWith('**') ? 'strong' : t.startsWith('__') ? 'u' : t.startsWith('~~') ? 's' : 'em';
        const n = wrap === 'em' ? 1 : 2;
        const el = h(wrap); inline(t.slice(n, -n), m, el); into.appendChild(el);
      }
    }
    if (last < text.length) into.appendChild(document.createTextNode(text.slice(last)));
  }

  function renderContent(text: string, m: Maps): DocumentFragment {
    const frag = document.createDocumentFragment();
    let last = 0;
    for (const x of text.matchAll(/```(?:[\w+-]*\n)?([\s\S]*?)```/g)) {
      const i = x.index ?? 0;
      if (i > last) inline(text.slice(last, i), m, frag);
      frag.appendChild(h('pre', { class: 'codeblock' }, x[1].replace(/\n$/, '')));
      last = i + x[0].length;
    }
    if (last < text.length) inline(text.slice(last), m, frag);
    return frag;
  }

  const dayKey = (t: number) => new Date(t).toDateString();
  function msgEl(m: Msg, prev?: Msg): HTMLElement {
    knownUsers.set(m.author.toLowerCase(), m.authorId);
    for (const [id, n] of Object.entries(m.users)) knownUsers.set(n.toLowerCase(), id);
    const newDay = !prev || dayKey(prev.at) !== dayKey(m.at);
    const compact = !!prev && !newDay && prev.authorId === m.authorId && m.at - prev.at < 5 * 60_000;
    const time = new Date(m.at).toLocaleTimeString(undefined, { timeStyle: 'short' });
    const hidden = !m.content && !m.attachments.length && !m.embeds.length && !m.bot && m.authorId !== botInfo.id;
    const body = h('div', { class: 'text' });
    if (m.content) body.append(renderContent(m.content, m));
    else if (hidden) body.append(h('i', { class: 'mute' }, 'Message content hidden. Enable the Message Content intent for this bot in the Developer Portal.'));
    for (const a of m.attachments) {
      if (a.type.startsWith('image/')) body.append(h('img', { class: 'att', src: a.url, alt: a.name }));
      else body.append(h('div', { class: 'file' }, icon('pkg', 14), `${a.name} · ${(a.size / 1024).toFixed(0)} kB`));
    }
    for (const e of m.embeds) {
      body.append(h('div', { class: 'embed', style: e.color ? `border-color:${e.color}` : '' },
        e.title ? h('div', { class: 'et' }, e.title) : null, e.description ? h('div', { class: 'ed' }, e.description) : null,
        e.image ? h('img', { class: 'att', src: e.image }) : null));
    }
    const row = h('div', { class: 'msg' + (compact ? ' compact' : '') },
      compact ? h('span', { class: 'gutter-time' }, time) : h('img', { class: 'avatar', src: m.avatar }),
      h('div', { class: 'mbody' },
        compact ? null : h('div', { class: 'mhead' }, h('span', { class: 'author', style: m.color ? `color:${m.color}` : '' }, m.author),
          m.bot ? h('span', { class: 'tag bot-tag' }, 'BOT') : null, h('span', { class: 't' }, time), m.edited ? h('span', { class: 't' }, '(edited)') : null),
        body));
    if (!newDay) return row;
    const sep = h('div', {}, h('div', { class: 'daysep' }, h('span', {}, new Date(m.at).toLocaleDateString(undefined, { dateStyle: 'full' }))), row);
    sep.style.display = 'contents';
    return sep;
  }

  /* ---------------- voice state (global, survives tab switches) ---------------- */
  const V = { channelId: null as string | null, name: '', members: [] as any[], listening: false, mic: false, recording: false, startedAt: 0, speakers: new Set<string>(), status: '' };
  let voiceRefresh: (() => void) | undefined;
  let micHandle: { ctx: AudioContext; stream: MediaStream; node: ScriptProcessorNode } | undefined;
  const chIndex: Record<string, { id: string; name: string; type: string; guildId: string }> = {};

  on('voice.state', s => {
    V.channelId = s.channelId; V.members = s.members ?? []; V.listening = !!s.listening;
    if (s.name) V.name = s.name;
    if (!s.channelId) { V.speakers.clear(); void stopMic(); }
    voiceRefresh?.();
  });
  on('voice.speaking', p => { p.on ? V.speakers.add(p.userId) : V.speakers.delete(p.userId); document.querySelectorAll(`[data-uid="${p.userId}"]`).forEach(e => e.classList.toggle('speaking', p.on)); });
  on('recording.state', s => { V.recording = s.recording; V.startedAt = s.startedAt ?? 0; V.status = s.recording ? 'Recording…' : V.status; voiceRefresh?.(); });
  on('recording.finished', () => { toast('Recording saved – follow progress in the Recordings tab'); });
  on('pipeline', p => { if (p.stage !== 'record') { V.status = `${p.stage}: ${p.state}${p.detail ? ' – ' + p.detail : ''}`; voiceRefresh?.(); } });
  on('voice.speak', p => { V.mic = p.on; voiceRefresh?.(); });
  on('transcript.ready', () => toast('Transcript ready'));
  on('report.ready', () => toast('Report ready'));

  async function stopMic() {
    if (!micHandle) return;
    const m = micHandle; micHandle = undefined;
    m.node.disconnect(); m.stream.getTracks().forEach(t => t.stop()); await m.ctx.close().catch(() => {});
    await api.call('discord.speakStop').catch(() => {});
    V.mic = false; voiceRefresh?.();
  }
  async function toggleMic() {
    if (micHandle) { await stopMic(); return; }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    const ctx = new AudioContext({ sampleRate: 48000 });
    const src = ctx.createMediaStreamSource(stream);
    const node = ctx.createScriptProcessor(2048, 1, 1);
    await api.call('discord.speakStart');
    node.onaudioprocess = e => {
      const mono = e.inputBuffer.getChannelData(0);
      const out = new Int16Array(mono.length * 2);
      for (let i = 0; i < mono.length; i++) { const v = Math.max(-1, Math.min(1, mono[i])) * 32767; out[2 * i] = v; out[2 * i + 1] = v; }
      api.call('discord.speakChunk', new Uint8Array(out.buffer)).catch(() => {});
    };
    src.connect(node); node.connect(ctx.destination);
    micHandle = { ctx, stream, node };
    V.mic = true; voiceRefresh?.();
  }

  // Playback of the bot's received audio (only while "listen" is on).
  let actx: AudioContext | undefined;
  const nextAt: Record<string, number> = {};
  on('voice.ui-audio', (p: { userId: string; pcm: Uint8Array }) => {
    actx ??= new AudioContext({ sampleRate: 48000 });
    const i16 = new Int16Array(p.pcm.buffer, p.pcm.byteOffset, p.pcm.byteLength >> 1);
    const frames = i16.length >> 1;
    const buf = actx.createBuffer(2, frames, 48000);
    const l = buf.getChannelData(0), r = buf.getChannelData(1);
    for (let i = 0; i < frames; i++) { l[i] = i16[2 * i] / 32768; r[i] = i16[2 * i + 1] / 32768; }
    const src = actx.createBufferSource(); src.buffer = buf; src.connect(actx.destination);
    const t = Math.max(actx.currentTime + 0.05, nextAt[p.userId] ?? 0);
    src.start(t); nextAt[p.userId] = t + buf.duration;
  });

  /* ---------------- servers page ---------------- */
  const msgCache: Record<string, Msg[]> = {};
  let currentText = '';
  let chatAppend: ((m: Msg) => void) | undefined;
  on('discord.message', (m: Msg) => {
    (msgCache[m.channelId] ??= []).push(m);
    if (m.channelId === currentText) chatAppend?.(m);
  });

  async function serversPage(into: HTMLElement) {
    const side = h('div', { class: 'side' });
    const tree = h('div', { class: 'tree' });
    const dock = h('div', { class: 'dock' });
    side.append(h('div', { class: 'side-title' }, 'Servers'), tree, dock);
    const main = h('div', { class: 'main' });
    into.replaceChildren(side, main);
    main.append(h('div', { class: 'empty' }, icon('server', 40), h('div', {}, 'Pick a channel on the left'),
      botInfo.messageContent ? null : h('div', { class: 'hint' }, 'Message Content intent is off: message text from others is hidden.')));

    /* voice dock: always visible while the bot is in a voice channel */
    let timer: number | undefined;
    const btn = (ic: string, label: string, active: boolean, fn: () => void, cls = '') =>
      h('button', { class: `ibtn ${active ? 'on' : ''} ${cls}`, title: label, onclick: () => guard(async () => fn()) }, icon(ic, 18));
    const renderDock = () => {
      clearInterval(timer);
      if (!V.channelId) { dock.style.display = 'none'; return; }
      dock.style.display = '';
      const rec = h('div', { class: 'dock-status' });
      const tick = () => {
        rec.textContent = V.recording
          ? `● REC ${new Date(Date.now() - V.startedAt).toISOString().substr(11, 8)}`
          : (V.status || 'Muted · not listening');
        rec.classList.toggle('rec', V.recording);
      };
      tick(); if (V.recording) timer = window.setInterval(tick, 1000);
      dock.replaceChildren(
        h('div', { class: 'dock-title' }, icon('volume', 15), V.name || 'Voice'),
        rec,
        h('div', { class: 'dock-btns' },
          btn('headphones', V.listening ? 'Stop listening' : 'Listen through bot', V.listening, () => api.call('discord.setListen', { on: !V.listening })),
          btn('mic', V.mic ? 'Stop speaking' : 'Speak through bot', V.mic, () => toggleMic()),
          btn(V.recording ? 'stop' : 'rec', V.recording ? 'Stop recording' : 'Start meeting recording', V.recording,
            () => V.recording ? api.call('recorder.stop') : api.call('recorder.start', { channel: V.name }), V.recording ? 'danger' : 'rec'),
          btn('logout', 'Leave channel', false, () => api.call('discord.leaveVoice'), 'leave')));
    };

    /* voice room view */
    let roomChannel = '';
    const renderRoom = async (room: HTMLElement, c: { id: string; name: string }) => {
      const joined = V.channelId === c.id;
      let members: any[] = joined ? V.members : await api.call('discord.channelMembers', { channelId: c.id }).catch(() => []);
      room.replaceChildren(
        h('div', { class: 'chead' }, icon('volume', 18), h('b', {}, c.name), h('span', { class: 'grow' }),
          h('button', { class: joined ? 'danger' : '', onclick: () => guard(async () => {
            if (joined) await api.call('discord.leaveVoice'); else await api.call('discord.joinVoice', { channelId: c.id });
          }) }, joined ? 'Leave channel' : 'Join as bot')),
        h('div', { class: 'room' },
          h('div', { class: 'members' }, ...(members.length ? members.map((u: any) =>
            h('div', { class: 'member' + (V.speakers.has(u.id) ? ' speaking' : ''), 'data-uid': u.id },
              h('img', { src: u.avatar }), h('span', {}, u.name), u.bot ? h('span', { class: 'tag bot-tag' }, 'BOT') : null))
            : [h('div', { class: 'mute' }, 'Nobody in this channel.')])),
          h('div', { class: 'hint', style: 'margin-top:18px' }, joined
            ? 'The bot is connected muted. Use the controls on the left to listen, speak or record. Tell participants they are being recorded.'
            : 'Join to listen, speak or record. The bot joins muted; nothing is heard or recorded until you enable it.')));
    };
    voiceRefresh = () => { renderDock(); if (roomChannel && page === 'servers') { const r = main.querySelector('.voiceroom') as HTMLElement | null; const c = chIndex[roomChannel]; if (r && c) void renderRoom(r, c); } };

    /* text channel view */
    const openText = async (c: { id: string; name: string }) => {
      currentText = c.id; roomChannel = '';
      const list = h('div', { class: 'msgs' });
      const input = h('textarea', { rows: 1, placeholder: `Message #${c.name} as ${botInfo.username}`, maxLength: 2000 }) as HTMLTextAreaElement;
      const send = async () => {
        let text = input.value.trim(); if (!text) return;
        // Friendly syntax: @Name and #channel are converted to real mentions.
        text = text.replace(/(^|\s)@([^\s@#<]+)/g, (full, sp, n) => knownUsers.has(n.toLowerCase()) ? `${sp}<@${knownUsers.get(n.toLowerCase())}>` : full)
          .replace(/(^|\s)#([\w-]+)/g, (full, sp, n) => { const t = Object.values(chIndex).find(x => x.name === n); return t ? `${sp}<#${t.id}>` : full; });
        input.disabled = true;
        const ok = await guard(() => api.call('discord.sendMessage', { channelId: c.id, content: text }).then(() => true));
        input.disabled = false; input.focus();
        if (ok) { input.value = ''; input.style.height = ''; }
      };
      input.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } };
      input.oninput = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 160) + 'px'; };
      insertIntoComposer = t => { input.value += t; input.focus(); };
      main.replaceChildren(
        h('div', { class: 'chead' }, icon('hash', 18), h('b', {}, c.name), h('span', { class: 'grow' }), h('span', { class: 'hint', style: 'margin:0' }, 'Tip: type @Name or #channel; click a mention to reuse it')),
        list,
        h('div', { class: 'composer' }, input, h('button', { class: 'send', title: 'Send (Enter)', onclick: send }, icon('send', 18))));
      let prev: Msg | undefined;
      const add = (m: Msg) => { list.append(msgEl(m, prev)); prev = m; list.scrollTop = list.scrollHeight; };
      chatAppend = add;
      list.append(h('div', { class: 'mute', style: 'padding:16px' }, 'Loading…'));
      const msgs: Msg[] = await guard(() => api.call('discord.messages', { channelId: c.id })) ?? [];
      if (currentText !== c.id) return;
      list.replaceChildren(); msgCache[c.id] = msgs; prev = undefined;
      msgs.forEach(add);
      if (!msgs.length) list.append(h('div', { class: 'mute', style: 'padding:16px' }, 'No messages to show.'));
      input.focus();
    };

    const select = (id: string) => {
      const c = chIndex[id]; if (!c) return;
      tree.querySelectorAll('.ch.sel').forEach(x => x.classList.remove('sel'));
      tree.querySelector(`[data-ch="${id}"]`)?.classList.add('sel');
      if (c.type === 'text') void openText(c);
      else {
        currentText = ''; chatAppend = undefined; roomChannel = id;
        const room = h('div', { class: 'voiceroom' });
        main.replaceChildren(room); void renderRoom(room, c);
      }
    };
    goChannel = select;

    const guilds = await guard(() => api.call('discord.guilds')) ?? [];
    for (const g of guilds) {
      const group = h('div', { class: 'group' });
      const head = h('div', { class: 'guild', onclick: () => group.classList.toggle('collapsed') },
        g.icon ? h('img', { src: g.icon }) : h('span', { class: 'gi' }, g.name.slice(0, 1)), h('span', { class: 'gn' }, g.name), icon('chevron', 14));
      tree.append(head, group);
      let cat = '\u0000';
      for (const c of g.channels) {
        chIndex[c.id] = { id: c.id, name: c.name, type: c.type, guildId: g.id };
        if (c.parent !== cat) { cat = c.parent; if (cat) group.append(h('div', { class: 'cat' }, cat)); }
        group.append(h('div', { class: 'ch', 'data-ch': c.id, onclick: () => select(c.id) },
          icon(c.type === 'text' ? 'hash' : 'volume', 15), h('span', {}, c.name)));
      }
    }
    renderDock();
    if (currentText && chIndex[currentText]) select(currentText);
    else if (V.channelId && chIndex[V.channelId]) select(V.channelId);
  }

  /* ---------------- recordings & pipeline ---------------- */
  type Stage = { state: string; pct: number; detail: string };
  const pipeState: Record<string, Record<string, Stage>> = {};
  let refreshRecordings: (() => void) | undefined;
  on('pipeline', p => {
    (pipeState[p.dir] ??= {})[p.stage] = { state: p.state, pct: p.pct, detail: p.detail };
    if (p.state === 'error') toast(`${p.stage}: ${p.detail}`, true);
    refreshRecordings?.();
  });

  async function recordingsPage(into: HTMLElement) {
    const page = h('div', { class: 'page' }, h('h2', {}, 'Recordings'));
    into.replaceChildren(page);
    const list = h('div');
    page.append(h('div', { class: 'hint' }, 'Pipeline: record → transcribe → report → (optional) post to Discord. Choose connections and the report destination under Plugins & add-ons.'), list);
    const stageEl = (label: string, st?: Stage, fileDone?: boolean) => {
      const state = st?.state ?? (fileDone ? 'done' : 'idle');
      const icon = ({ done: '✅', running: '⏳', error: '❌', skipped: '⏭', idle: '⚪' } as Record<string, string>)[state];
      const bar = state === 'running' ? h('div', { style: 'height:6px;background:#1e1f22;border-radius:3px;margin-top:4px' },
        h('div', { style: `height:100%;width:${Math.max(5, st!.pct)}%;background:var(--accent);border-radius:3px` })) : null;
      return h('div', { style: 'flex:1;min-width:150px' }, h('div', {}, `${icon} ${label}`),
        h('div', { class: state === 'error' ? 'err' : 'hint', style: 'margin:0' }, st?.detail || (state === 'idle' ? 'not run' : '')), bar);
    };
    const render = async () => {
      const recs: any[] = await guard(() => api.call('recorder.list')) ?? [];
      if (!recs.length) { list.replaceChildren(h('div', { class: 'mute' }, 'No recordings yet. Join a voice channel and start a meeting recording.')); return; }
      list.replaceChildren(...recs.map(r => {
        const ps = pipeState[r.dir] ?? {};
        const mins = Math.max(1, Math.round(r.durationMs / 60000));
        const view = (file: string) => async () => {
          const txt = await guard(() => api.call('recorder.read', { dir: r.dir, file }));
          if (txt !== undefined) { out.textContent = txt as string; out.style.display = ''; }
        };
        const out = h('pre', { style: 'display:none;white-space:pre-wrap;background:var(--bg);padding:10px;border-radius:6px;max-height:320px;overflow:auto' });
        return h('div', { class: 'panel' },
          h('h3', {}, `🔊 ${r.channel || 'Recording'} `, h('span', { class: 'tag' }, new Date(r.startedAt).toLocaleString() + ' · ' + mins + ' min')),
          h('div', { class: 'mute' }, 'Speakers: ' + (r.speakers.join(', ') || '—')),
          h('div', { class: 'row', style: 'margin:10px 0;align-items:flex-start;gap:14px' },
            stageEl('Recorded', ps.record, true), stageEl('Transcript', ps.transcribe, r.hasTranscript),
            stageEl('Report', ps.report, r.hasReport), ps.deliver ? stageEl('Posted', ps.deliver) : null),
          h('div', { class: 'row' },
            h('button', { class: 'ghost', onclick: () => guard(() => api.call('transcribe.run', { dir: r.dir })) }, r.hasTranscript ? 'Re-transcribe' : 'Transcribe'),
            h('button', { class: 'ghost', disabled: !r.hasTranscript, onclick: () => guard(() => api.call('report.run', { dir: r.dir })) }, r.hasReport ? 'Regenerate report' : 'Generate report'),
            h('button', { class: 'ghost', disabled: !r.hasTranscript, onclick: view('transcript.md') }, 'View transcript'),
            h('button', { class: 'ghost', disabled: !r.hasReport, onclick: view('report.md') }, 'View report'),
            h('button', { class: 'ghost', onclick: () => api.call('shell.open', { path: r.dir }) }, 'Open folder'),
            h('button', { class: 'danger', onclick: async () => { if (confirm('Delete this recording and its transcript/report?')) { await api.call('recorder.delete', { dir: r.dir }); render(); } } }, 'Delete')),
          out);
      }));
    };
    refreshRecordings = () => { if (page.isConnected) void render(); else refreshRecordings = undefined; };
    await render();
  }

  /* ---------------- plugins page ---------------- */
  const LS = {
    get: (k: string) => localStorage.getItem('botlens.' + k) ?? '',
    set: (k: string, v: string) => localStorage.setItem('botlens.' + k, v),
  };
  async function pushConfig() {
    for (const id of ['transcribe', 'report']) {
      const cid = LS.get(id + '.conn');
      if (cid) await api.call(id + '.configure', { connectionId: cid, auto: LS.get(id + '.auto') !== '0', postChannelId: id === 'report' ? LS.get('report.post') : undefined }).catch(() => {});
    }
  }
  const KIND: Record<string, string> = { transcribe: 'stt', report: 'llm' };

  async function pluginsPage(into: HTMLElement) {
    const page = h('div', { class: 'page' }, h('h2', {}, 'Plugins'));
    into.replaceChildren(page);
    const plugins: any[] = await api.call('plugins.list');
    for (const p of plugins) {
      const box = h('div', { class: 'panel' }, h('h3', {}, p.name, ' ', h('span', { class: 'tag' }, 'v' + p.version + (p.builtin ? ' · core' : '')),
        p.error ? h('span', { class: 'err' }, ' ' + p.error) : null), h('div', { class: 'mute' }, p.description ?? ''));
      if (!p.builtin) {
        const t = h('input', { type: 'checkbox', checked: p.enabled }) as HTMLInputElement;
        t.onchange = async () => { await guard(() => api.call('plugins.setEnabled', { id: p.id, on: t.checked })); await pushConfig(); pluginsPage(into); };
        box.append(h('label', { class: 'check' }, t, 'Enabled'));
        if (p.enabled && KIND[p.id]) box.append(await connPicker(p.id, KIND[p.id], () => pluginsPage(into)));
        if (p.enabled && p.id === 'whisper-local') box.append(await whisperPanel(() => pluginsPage(into)));
      }
      page.append(box);
    }
    page.append(h('div', { class: 'hint' }, 'External plugins: drop a folder with plugin.json into the data folder under "plugins".'));
  }

  async function connPicker(pluginId: string, kind: string, refresh: () => void) {
    const conns: Conn[] = await api.call('connections.list', { kind });
    const sel = h('select') as HTMLSelectElement;
    sel.append(h('option', { value: '' }, '— choose connection —'));
    for (const c of conns) sel.append(h('option', { value: c.id }, c.name));
    sel.value = LS.get(pluginId + '.conn');
    const auto = h('input', { type: 'checkbox', checked: LS.get(pluginId + '.auto') !== '0' }) as HTMLInputElement;
    const apply = async () => { LS.set(pluginId + '.conn', sel.value); LS.set(pluginId + '.auto', auto.checked ? '1' : '0'); await pushConfig(); toast('Saved'); };
    sel.onchange = auto.onchange = apply;
    const run = h('button', { class: 'ghost', onclick: () => toast('Runs automatically after recording; for older recordings open the folder.') }, '?');
    void run;
    let dest: HTMLElement | null = null;
    if (pluginId === 'report') {
      const guilds: any[] = await api.call('discord.guilds').catch(() => []);
      const ds = h('select') as HTMLSelectElement;
      ds.append(h('option', { value: '' }, 'Save to the recording folder only'));
      for (const g of guilds) for (const c of g.channels.filter((x: any) => x.type === 'text'))
        ds.append(h('option', { value: c.id }, `Also post to Discord: ${g.name} / #${c.name}`));
      ds.value = LS.get('report.post');
      ds.onchange = async () => { LS.set('report.post', ds.value); await pushConfig(); toast('Report destination saved'); };
      dest = h('div', {}, h('label', {}, 'Where should the report go?'), ds,
        h('div', { class: 'hint' }, 'The report is always saved as report.md in the recording folder (Recordings tab). Posting needs Send Messages + Attach Files in that channel.'));
    }
    return h('div', {}, h('label', {}, kind === 'stt' ? 'Transcription connection' : 'LLM connection'), sel,
      h('label', { class: 'check' }, auto, 'Run automatically after a recording'), dest,
      newConnForm(kind, refresh, kind === 'llm' ? await api.call('vendors.list') : []));
  }

  /* Add-on: local Whisper installer. Plugin on/off above decides whether the server runs with the app. */
  async function whisperPanel(refresh: () => void): Promise<HTMLElement> {
    const s = await api.call('whisper-local.status');
    const box = h('div', { style: 'margin-top:10px' });
    if (!s.platformOk) return h('div', { class: 'hint' }, 'Automatic install is Windows-only for now. Run any OpenAI-compatible Whisper server yourself and add it as a transcription connection.');
    const prog = h('div', { class: 'hint' });
    on('addon.progress', p => { prog.textContent = `${p.phase}${p.pct ? ' ' + p.pct + '%' : ''}`; });
    on('addon.status', () => refresh());
    const model = h('select', {}, ...Object.entries(s.models as Record<string, { label: string; mb: number }>)
      .map(([k, m]) => h('option', { value: k }, `${m.label} – ${m.mb} MB`))) as HTMLSelectElement;
    model.value = s.model;
    const variant = h('select', {}, h('option', { value: 'cpu' }, 'CPU (works everywhere)'), h('option', { value: 'cuda' }, 'NVIDIA GPU (CUDA 12)')) as HTMLSelectElement;
    variant.value = s.variant;
    const install = h('button', { onclick: async (e: Event) => {
      const m = s.models[model.value];
      if (!confirm(`BotLens will download:\n• whisper.cpp for Windows from github.com/ggml-org/whisper.cpp (~${variant.value === 'cuda' ? '500' : '10'} MB)\n• model "${model.value}" (${m.mb} MB) from huggingface.co/ggerganov/whisper.cpp\n\nContinue?`)) return;
      (e.target as HTMLButtonElement).disabled = true;
      const r = await guard(() => api.call('whisper-local.install', { model: model.value, variant: variant.value }));
      if (r) {
        LS.set('transcribe.conn', r.connectionId); LS.set('transcribe.auto', '1');
        await api.call('plugins.setEnabled', { id: 'transcribe', on: true });
        await pushConfig(); toast('Local Whisper installed and selected for transcription');
      }
      refresh();
    } }, s.installed ? 'Reinstall / change model' : 'Install');
    const add = (...k: (Node | null)[]) => k.forEach(x => x && box.append(x));
    add(h('h4', { style: 'margin:10px 0 0' }, 'Local Whisper server'),
      h('div', { class: 'hint' }, s.installed ? `Installed (${s.model}, ${s.variant}). ${s.running ? '🟢 running on 127.0.0.1:' + s.port : '⚪ stopped'}` : 'Not installed.'),
      s.error ? h('div', { class: 'err' }, s.error) : null,
      h('label', {}, 'Model'), model, h('label', {}, 'Build'), variant, h('div', { class: 'row', style: 'margin-top:10px' }, install,
        s.installed ? h('button', { class: 'ghost', onclick: async () => { await guard(() => api.call(s.running ? 'whisper-local.stop' : 'whisper-local.start')); refresh(); } }, s.running ? 'Stop' : 'Start') : null,
        s.installed ? h('button', { class: 'danger', onclick: async () => { if (confirm('Remove Whisper binaries, models and its connection?')) { await api.call('whisper-local.uninstall'); refresh(); } } }, 'Uninstall') : null),
      s.installed ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.autostart, onchange: (e: Event) => api.call('whisper-local.setAutostart', { on: (e.target as HTMLInputElement).checked }) }), 'Start the server together with BotLens') : null,
      prog);
    return box;
  }

  type Vendor = { id: string; label: string; endpoint: string; model: string; needsKey: boolean; note?: string };
  function newConnForm(kind: string, done: () => void, vendors: Vendor[]): HTMLElement {
    const f = (ph: string, type = 'text') => h('input', { placeholder: ph, type }) as HTMLInputElement;
    const name = f('Name'), endpoint = f(kind === 'stt' ? 'Endpoint (https://api.openai.com/v1 or http://localhost:8000/v1)' : 'Endpoint (empty = vendor default)');
    const model = f(kind === 'stt' ? 'Model (whisper-1)' : 'Model (e.g. claude-sonnet-5-5, gpt-5, llama3.1)');
    const key = f('API key (optional for local)', 'password'), lang = f('Language code (optional, e.g. cs)');
    const vendor = h('select', {}, ...vendors.map(v => h('option', { value: v.id }, v.label))) as HTMLSelectElement;
    const vNote = h('div', { class: 'hint' });
    const fillVendor = () => {
      const v = vendors.find(x => x.id === vendor.value); if (!v) return;
      endpoint.value = v.endpoint; model.value = v.model;
      key.placeholder = v.needsKey ? 'API key' : 'API key (not needed for local)';
      vNote.textContent = v.note ?? '';
      if (!name.value || vendors.some(x => x.label === name.value)) name.value = v.label;
    };
    vendor.onchange = fillVendor;
    const d = h('details', {}, h('summary', {}, '+ New connection'));
    if (kind === 'llm') fillVendor();
    d.append(name, ...(kind === 'llm' ? [vendor, vNote] : []), endpoint, model, key, ...(kind === 'stt' ? [lang] : []),
      h('div', { style: 'margin-top:10px' }, h('button', {
        onclick: () => guard(async () => {
          const config: Record<string, string> = { endpoint: endpoint.value, model: model.value };
          if (kind === 'llm') config.vendor = vendor.value;
          if (kind === 'stt' && lang.value) config.language = lang.value;
          if (kind === 'stt' && !endpoint.value) throw new Error('Endpoint is required');
          await api.call('connections.create', { kind, name: name.value || kind, config, secret: key.value || undefined });
          done();
        }),
      }, 'Save connection')));
    return d;
  }

  /* ---------------- settings page ---------------- */
  async function settingsPage(into: HTMLElement) {
    const o = await api.call('settings.overview');
    const page = h('div', { class: 'page' }, h('h2', {}, 'Settings & stored data'));
    const rows = o.connections.map((c: Conn) => h('tr', {},
      h('td', {}, c.name), h('td', {}, h('span', { class: 'tag' }, c.kind)),
      h('td', { class: 'mute' }, c.config.botName ?? c.config.endpoint ?? ''),
      h('td', {}, c.hasSecret ? '🔑 stored' : '—'),
      h('td', {}, h('button', { class: 'danger', onclick: async () => {
        if (confirm(`Delete "${c.name}"?`)) { await api.call('connections.remove', { id: c.id }); settingsPage(into); }
      } }, 'Delete'))));
    page.append(h('div', { class: 'panel' }, h('h3', {}, 'Saved connections'),
      rows.length ? h('table', {}, h('tr', {}, h('th', {}, 'Name'), h('th', {}, 'Kind'), h('th', {}, 'Detail'), h('th', {}, 'Secret'), h('th', {})), ...rows)
        : h('div', { class: 'mute' }, 'Nothing saved.')));
    page.append(h('div', { class: 'panel' }, h('h3', {}, 'Folders'),
      h('div', { class: 'mute' }, 'Recordings, transcripts and reports: ' + o.outputDir),
      h('div', { class: 'row', style: 'margin-top:8px' },
        h('button', { class: 'ghost', onclick: () => api.call('shell.open', { path: o.outputDir }) }, 'Open output folder'),
        h('button', { class: 'ghost', onclick: () => api.call('shell.open', { path: o.dataDir }) }, 'Open app data folder'))));
    page.append(h('div', { class: 'panel' }, h('h3', {}, 'Danger zone'),
      h('button', { class: 'danger', onclick: async () => {
        if (confirm('Delete ALL saved connections and tokens? Recordings are kept.')) {
          await api.call('settings.wipe'); localStorage.clear(); settingsPage(into);
        }
      } }, 'Delete all saved connections')));
    into.replaceChildren(page);
  }

  /* ---------------- demo mode (open index.html#demo): fake data for UI work and screenshots ---------------- */
  function demo() {
    const now = Date.now();
    const maps = { users: { '111': 'Alice', '222': 'Bob' }, channels: { '9002': { name: 'announcements', voice: false }, '9001': { name: 'Standup room', voice: true } }, roles: { '9003': { name: 'Team', color: '#5eead4' } } };
    const av = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#7c8cff"/></svg>');
    const mk = (i: number, who: string, id: string, content: string, ago: number): Msg => ({
      id: 'm' + i, channelId: '9000', authorId: id, author: who, color: id === '111' ? '#f9a8d4' : '', bot: id === 'bot', avatar: av,
      content, attachments: [], embeds: [], at: now - ago * 60000, edited: false, ...maps });
    const msgs = [
      mk(1, 'Alice', '111', 'Morning! Notes from yesterday are in <#9002>. <@222> can you check **item 3**? Details: https://example.com/spec.', 190),
      mk(2, 'Alice', '111', 'Also pinging <@&9003> - standup in <#9001> <t:' + Math.floor(now / 1000 + 600) + ':R>.', 189),
      mk(3, 'Bob', '222', 'On it. Use `npm run dev` then:\n```\nnpm test\n```', 120),
      mk(4, 'BotLens', 'bot', 'Recording saved. ~~old~~ *new* __underlined__', 5),
    ];
    const fake: Record<string, unknown> = {
      'discord.guilds': [{ id: 'g1', name: 'Demo server', icon: null, channels: [
        { id: '9000', name: 'general', parent: 'Text', type: 'text' }, { id: '9002', name: 'announcements', parent: 'Text', type: 'text' },
        { id: '9001', name: 'Standup room', parent: 'Voice', type: 'voice' }] }],
      'discord.messages': msgs,
      'discord.channelMembers': [{ id: '111', name: 'Alice', bot: false, avatar: av }, { id: '222', name: 'Bob', bot: false, avatar: av }],
      'plugins.list': [], 'connections.list': [], 'settings.overview': { connections: [], plugins: [], dataDir: '', outputDir: '' },
      'recorder.list': [],
    };
    api = { call: async (n: string) => fake[n] ?? true, onEvent: () => {} };
    showApp({ id: 'bot', username: 'BotLens', avatar: av, messageContent: true });
  }
  if (location.hash === '#demo') demo(); else showLogin();
})();
