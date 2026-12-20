import { api, on } from '../api.js';
import { h, icon, toast, guard, modal } from '../dom.js';
import { hooks } from '../hooks.js';
import { renderContent } from '../markdown.js';
import { state } from '../state.js';
import { V, voiceHooks, toggleMic } from '../voice.js';
import { openEmbedBuilder } from '../embedBuilder.js';
import type { Msg, Channel, PluginInfo } from '../types.js';

const knownUsers = new Map<string, string>(); // lowercase display name -> id
const chIndex: Record<string, Channel> = {};
const msgCache: Record<string, Msg[]> = {};
let currentText = '';
let guildOf: Record<string, string> = {};
let chatRender: (() => void) | undefined;
let chatAppend: ((m: Msg) => void) | undefined;
let captionsOn = false;
const captionLines: { name: string; text: string }[] = [];
let captionsRender: (() => void) | undefined;
let reloadTree: (() => void) | undefined;

const EMOJIS = ['👍', '👎', '❤️', '😂', '😮', '😢', '😡', '🎉', '🙏', '👀', '✅', '❌', '🔥', '💯', '🤔', '👏', '😅', '😍', '🚀', '⭐', '💡', '📌', '⚠️', '🙌', '😎', '🤝', '💪', '🥳', '😬', '🤯', '🫡', '📣', '☕', '🐻'];
const emojiKey = (e: { id: string; name: string }) => (e.id ? `${e.name}:${e.id}` : e.name);
const dayKey = (t: number) => new Date(t).toDateString();

on('discord.message', (m: Msg) => {
  // Only channels that were opened are cached (and capped), so a busy server cannot grow memory without bound.
  const cached = msgCache[m.channelId];
  if (cached) { cached.push(m); if (cached.length > 400) cached.splice(0, cached.length - 400); }
  if (cached && m.channelId === currentText) chatAppend?.(m);
});
on('discord.messageUpdate', (m: Msg) => {
  const list = msgCache[m.channelId]; if (!list) return;
  const i = list.findIndex(x => x.id === m.id);
  if (i >= 0) { list[i] = m; if (m.channelId === currentText) chatRender?.(); }
});
on('discord.messageDelete', (p: { id: string; channelId: string }) => {
  const list = msgCache[p.channelId]; if (!list) return;
  msgCache[p.channelId] = list.filter(x => x.id !== p.id);
  if (p.channelId === currentText) chatRender?.();
});
on('discord.channels', () => reloadTree?.());
on('discord.message', (m: Msg) => { if (!chIndex[m.channelId]) reloadTree?.(); });
on('captions.state', s => { captionsOn = s.on; captionsRender?.(); });
on('caption', c => { captionLines.push({ name: c.name, text: c.text }); if (captionLines.length > 40) captionLines.shift(); captionsRender?.(); });

export async function serversPage(into: HTMLElement) {
  const side = h('div', { class: 'side' });
  const tree = h('div', { class: 'tree' });
  const dock = h('div', { class: 'dock' });
  side.append(h('div', { class: 'side-title' }, 'Servers', h('button', { class: 'ghost tiny', title: 'Reload channels', onclick: () => void loadTree() }, icon('refresh', 13))), tree, dock);
  const main = h('div', { class: 'main' });
  into.replaceChildren(side, main);
  main.append(h('div', { class: 'empty' }, icon('server', 40), h('div', {}, 'Pick a channel on the left'),
    state.bot.messageContent ? null : h('div', { class: 'hint' }, 'Message Content intent is off: message text from others is hidden.')));

  const plugins: PluginInfo[] = await api.call('plugins.list').catch(() => []);
  const voiceControls = plugins.filter(p => p.enabled).flatMap(p => (p.voiceControls ?? []).map(c => ({ ...c, plugin: p.id })));

  /* ---------- voice dock ---------- */
  let timer: number | undefined;
  const btn = (ic: string, label: string, active: boolean, fn: () => void, cls = '') =>
    h('button', { class: `ibtn ${active ? 'on' : ''} ${cls}`, title: label, onclick: () => guard(async () => fn()) }, icon(ic, 18));
  const renderDock = () => {
    clearInterval(timer);
    if (!V.channelId) { dock.style.display = 'none'; return; }
    dock.style.display = '';
    const rec = h('div', { class: 'dock-status' });
    const tick = () => {
      rec.textContent = V.recording ? `● REC ${new Date(Date.now() - V.startedAt).toISOString().substr(11, 8)}` : (V.status || 'Muted · not listening');
      rec.classList.toggle('rec', V.recording);
    };
    tick(); if (V.recording) timer = window.setInterval(tick, 1000);
    dock.replaceChildren(
      h('div', { class: 'dock-title' }, icon('volume', 15), V.name || 'Voice'), rec,
      h('div', { class: 'dock-btns' },
        btn('headphones', V.listening ? 'Stop listening' : 'Listen through bot', V.listening, () => api.call('discord.setListen', { on: !V.listening })),
        btn('mic', V.mic ? 'Stop speaking' : 'Speak through bot', V.mic, () => toggleMic()),
        btn(V.recording ? 'stop' : 'rec', V.recording ? 'Stop recording' : 'Start meeting recording', V.recording,
          () => V.recording ? api.call('recorder.stop') : api.call('recorder.start', { channel: V.name }), V.recording ? 'danger' : 'rec'),
        ...voiceControls.map(c => btn(c.icon, c.label, c.id === 'captions' && captionsOn, () => api.call(`${c.plugin}.${c.rpc}`))),
        btn('logout', 'Leave channel', false, () => api.call('discord.leaveVoice'), 'leave')));
  };

  /* ---------- voice room ---------- */
  let roomChannel = '';
  const renderRoom = async (room: HTMLElement, c: Channel) => {
    const joined = V.channelId === c.id;
    const members: any[] = joined ? V.members : await api.call('discord.channelMembers', { channelId: c.id }).catch(() => []);
    const caps = h('div', { class: 'captions-box' });
    captionsRender = () => {
      caps.replaceChildren(...(captionsOn ? captionLines.slice(-12).map(l => h('div', {}, h('b', {}, l.name + ': '), l.text)) : []));
      caps.style.display = captionsOn ? '' : 'none'; caps.scrollTop = caps.scrollHeight;
    };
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
        caps,
        h('div', { class: 'hint', style: 'margin-top:18px' }, joined
          ? 'The bot is connected muted. Use the controls on the left to listen, speak or record. Recording start/stop is announced in this channel\'s chat.'
          : 'Join to listen, speak or record. The bot joins muted; nothing is heard or recorded until you enable it.')));
    captionsRender();
  };
  voiceHooks.refresh = () => {
    renderDock();
    const r = main.querySelector('.voiceroom') as HTMLElement | null;
    if (r && roomChannel && chIndex[roomChannel]) void renderRoom(r, chIndex[roomChannel]);
  };

  /* ---------- text channel / thread / DM ---------- */
  const openText = async (c: Channel) => {
    currentText = c.id; roomChannel = ''; captionsRender = undefined;
    const isDm = c.type === 'dm';
    let replyTo: Msg | undefined;
    let files: File[] = [];
    let showMembers = false;
    const list = h('div', { class: 'msgs' });
    const replyBar = h('div', { class: 'replybar', style: 'display:none' });
    const fileBar = h('div', { class: 'filebar', style: 'display:none' });
    const input = h('textarea', { rows: 1, placeholder: `Message ${isDm ? '' : '#'}${c.name} as ${state.bot.username}`, maxLength: 2000 }) as HTMLTextAreaElement;
    const memberPanel = h('div', { class: 'memberpanel', style: 'display:none' });

    const drawBars = () => {
      replyBar.style.display = replyTo ? '' : 'none';
      replyBar.replaceChildren(...(replyTo ? [icon('reply', 14), h('span', {}, `Replying to ${replyTo.author}: ${replyTo.content.slice(0, 60)}`), h('button', { class: 'ghost tiny', onclick: () => { replyTo = undefined; drawBars(); } }, icon('x', 12))] : []));
      fileBar.style.display = files.length ? '' : 'none';
      fileBar.replaceChildren(...files.map((f, i) => h('span', { class: 'chip' }, icon('clip', 12), `${f.name} (${(f.size / 1024).toFixed(0)} kB)`,
        h('button', { class: 'ghost tiny', onclick: () => { files.splice(i, 1); drawBars(); } }, icon('x', 11)))));
    };
    const addFiles = (fl: FileList | File[]) => { for (const f of Array.from(fl)) { if (files.length >= 10) break; if (f.size > 25 * 1024 * 1024) { toast(`${f.name} is larger than 25 MB`, true); continue; } files.push(f); } drawBars(); };

    const send = async () => {
      let text = input.value.trim();
      if (!text && !files.length) return;
      // Friendly syntax: @Name and #channel are converted to real mentions.
      text = text.replace(/(^|\s)@([^\s@#<]+)/g, (full, sp, n) => knownUsers.has(n.toLowerCase()) ? `${sp}<@${knownUsers.get(n.toLowerCase())}>` : full)
        .replace(/(^|\s)#([\w-]+)/g, (full, sp, n) => { const t = Object.values(chIndex).find(x => x.name === n); return t ? `${sp}<#${t.id}>` : full; });
      input.disabled = true;
      const ok = await guard(async () => {
        const payloadFiles = await Promise.all(files.map(async f => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
        await api.call('discord.sendMessage', { channelId: c.id, content: text, replyTo: replyTo?.id, files: payloadFiles });
        return true;
      });
      input.disabled = false; input.focus();
      if (ok) { input.value = ''; input.style.height = ''; replyTo = undefined; files = []; drawBars(); }
    };
    input.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } };
    input.oninput = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 160) + 'px'; };
    input.onpaste = e => { if (e.clipboardData?.files.length) { e.preventDefault(); addFiles(e.clipboardData.files); } };
    hooks.insertIntoComposer = t => { input.value += t; input.focus(); };
    const picker = h('input', { type: 'file', multiple: true, style: 'display:none', onchange: () => { addFiles(picker.files!); picker.value = ''; } }) as HTMLInputElement;

    const loadMembers = async () => {
      memberPanel.replaceChildren(h('div', { class: 'mute', style: 'padding:12px' }, 'Loading…'));
      const r = await guard(() => api.call('discord.members', { guildId: c.guildId }));
      if (!r) return;
      memberPanel.replaceChildren(h('div', { class: 'side-title' }, `Members (${r.members.length})`),
        r.limited ? h('div', { class: 'hint', style: 'padding:0 14px' }, 'Enable the "Server Members" intent in the Developer Portal for the full list. Showing only members the bot has seen.') : "",
        ...r.members.map((u: any) => h('div', { class: 'mem' }, h('img', { src: u.avatar }), h('span', { style: u.color ? `color:${u.color}` : '' }, u.name), u.bot ? h('span', { class: 'tag bot-tag' }, 'BOT') : null)));
    };

    /* message rendering */
    const reactBtn = (m: Msg) => h('button', { class: 'act', title: 'Add reaction', onclick: (e: Event) => { e.stopPropagation(); emojiPicker(e.currentTarget as HTMLElement, c.guildId, em => guard(() => api.call('discord.react', { channelId: c.id, messageId: m.id, emoji: em }))); } }, icon('smile', 15));
    const msgEl = (m: Msg, prev?: Msg): HTMLElement => {
      knownUsers.set(m.author.toLowerCase(), m.authorId);
      for (const [id, n] of Object.entries(m.users)) knownUsers.set(n.toLowerCase(), id);
      const newDay = !prev || dayKey(prev.at) !== dayKey(m.at);
      const compact = !!prev && !newDay && prev.authorId === m.authorId && m.at - prev.at < 5 * 60_000 && !m.reply;
      const time = new Date(m.at).toLocaleTimeString(undefined, { timeStyle: 'short' });
      const hidden = !m.content && !m.attachments.length && !m.embeds.length && !m.bot && m.authorId !== state.bot.id;
      const body = h('div', { class: 'text' });
      if (m.content) body.append(renderContent(m.content, m));
      else if (hidden) body.append(h('i', { class: 'mute' }, 'Message content hidden. Enable the Message Content intent for this bot in the Developer Portal.'));
      for (const a of m.attachments) {
        if (a.type.startsWith('image/')) body.append(h('img', { class: 'att', src: a.url, alt: a.name }));
        else body.append(h('div', { class: 'file' }, icon('clip', 14), `${a.name} · ${(a.size / 1024).toFixed(0)} kB`));
      }
      for (const e of m.embeds) body.append(h('div', { class: 'embed', style: e.color ? `border-color:${e.color}` : '' },
        e.author ? h('div', { class: 'ea' }, e.author) : null, e.title ? h('div', { class: 'et' }, e.title) : null, e.description ? h('div', { class: 'ed' }, e.description) : null,
        e.fields.length ? h('div', { class: 'efields' }, ...e.fields.map(f => h('div', { class: f.inline ? 'ef inline' : 'ef' }, h('b', {}, f.name), h('div', {}, f.value)))) : null,
        e.image ? h('img', { class: 'att', src: e.image }) : null, e.footer ? h('div', { class: 'efoot' }, e.footer) : null));
      if (m.reactions.length) body.append(h('div', { class: 'reactions' }, ...m.reactions.map(r =>
        h('button', { class: 'react' + (r.me ? ' me' : ''), onclick: () => guard(() => api.call('discord.react', { channelId: c.id, messageId: m.id, emoji: emojiKey(r.emoji) })) },
          r.emoji.id ? h('img', { class: 'emoji', src: `https://cdn.discordapp.com/emojis/${r.emoji.id}.webp?size=32` }) : r.emoji.name, ' ', String(r.count))),
        reactBtn(m)));
      if (m.threadId) body.append(h('button', { class: 'ghost tiny', style: 'margin-top:6px', onclick: () => hooks.goChannel(m.threadId) }, icon('thread', 12), ' Open thread'));
      const actions = h('div', { class: 'actions' },
        h('button', { class: 'act', title: 'Reply', onclick: () => { replyTo = m; drawBars(); input.focus(); } }, icon('reply', 15)),
        m.reactions.length ? null : reactBtn(m),
        isDm || c.type === 'thread' ? null : h('button', { class: 'act', title: 'Create thread', onclick: () => threadDialog(c, m) }, icon('thread', 15)),
        m.authorId === state.bot.id ? h('button', { class: 'act', title: 'Delete', onclick: () => confirm('Delete this message?') && guard(() => api.call('discord.deleteMessage', { channelId: c.id, messageId: m.id })) }, icon('trash', 15)) : null);
      const row = h('div', { class: 'msg' + (compact ? ' compact' : '') },
        compact ? h('span', { class: 'gutter-time' }, time) : h('img', { class: 'avatar', src: m.avatar }),
        h('div', { class: 'mbody' },
          m.reply ? h('div', { class: 'replyref', onclick: () => document.querySelector(`[data-mid="${m.reply!.id}"]`)?.scrollIntoView({ block: 'center' }) }, icon('reply', 12), h('b', {}, m.reply.author), ' ', m.reply.content) : null,
          compact ? null : h('div', { class: 'mhead' }, h('span', { class: 'author', style: m.color ? `color:${m.color}` : '' }, m.author),
            m.bot ? h('span', { class: 'tag bot-tag' }, 'BOT') : null, h('span', { class: 't' }, time), m.edited ? h('span', { class: 't' }, '(edited)') : null),
          body), actions);
      row.setAttribute('data-mid', m.id);
      if (!newDay) return row;
      const wrap = h('div', {}, h('div', { class: 'daysep' }, h('span', {}, new Date(m.at).toLocaleDateString(undefined, { dateStyle: 'full' }))), row);
      wrap.style.display = 'contents';
      return wrap;
    };
    const renderList = () => {
      const msgs = msgCache[c.id] ?? [];
      list.replaceChildren(h('button', { class: 'ghost tiny loadmore', onclick: () => void loadOlder() }, 'Load older messages'));
      let prev: Msg | undefined;
      for (const m of msgs) { list.append(msgEl(m, prev)); prev = m; }
      if (!msgs.length) list.append(h('div', { class: 'mute', style: 'padding:16px' }, 'No messages to show.'));
    };
    chatRender = () => { const top = list.scrollTop; const bottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40; renderList(); list.scrollTop = bottom ? list.scrollHeight : top; };
    chatAppend = m => {
      const msgs = msgCache[c.id]; const prev = msgs[msgs.length - 2];
      const near = list.scrollHeight - list.scrollTop - list.clientHeight < 120;
      list.append(msgEl(m, prev)); if (near) list.scrollTop = list.scrollHeight;
    };
    const loadOlder = async () => {
      const first = msgCache[c.id]?.[0]; if (!first) return;
      const older: Msg[] = await guard(() => api.call('discord.messages', { channelId: c.id, before: first.id })) ?? [];
      if (!older.length) { toast('No older messages'); return; }
      msgCache[c.id] = [...older, ...msgCache[c.id]]; chatRender?.();
    };
    list.addEventListener('dragover', e => e.preventDefault());
    list.addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer?.files.length) addFiles(e.dataTransfer.files); });

    main.replaceChildren(
      h('div', { class: 'chead' }, icon(isDm ? 'user' : c.type === 'thread' ? 'thread' : 'hash', 18), h('b', {}, c.name), h('span', { class: 'grow' }),
        isDm ? null : h('button', { class: 'ghost', title: 'Member list', onclick: () => { showMembers = !showMembers; memberPanel.style.display = showMembers ? '' : 'none'; if (showMembers) void loadMembers(); } }, icon('users', 16))),
      h('div', { class: 'chatrow' }, h('div', { class: 'chatcol' }, list, replyBar, fileBar,
        h('div', { class: 'composer' },
          h('button', { class: 'ghost iconbtn', title: 'Attach files (or paste / drop)', onclick: () => picker.click() }, icon('clip', 18)),
          h('button', { class: 'ghost iconbtn', title: 'Send an embed', onclick: () => openEmbedBuilder(c.id, c.name) }, icon('layout', 18)),
          input, picker, h('button', { class: 'send', title: 'Send (Enter)', onclick: send }, icon('send', 18)))), memberPanel));
    list.append(h('div', { class: 'mute', style: 'padding:16px' }, 'Loading…'));
    const msgs: Msg[] = await guard(() => api.call('discord.messages', { channelId: c.id })) ?? [];
    if (currentText !== c.id) return;
    msgCache[c.id] = msgs;
    renderList(); list.scrollTop = list.scrollHeight; input.focus();
  };

  const threadDialog = (c: Channel, m: Msg) => {
    const { body, close } = modal('Create thread');
    const name = h('input', { placeholder: 'Thread name', value: m.content.slice(0, 40) || 'Thread' }) as HTMLInputElement;
    body.append(h('label', {}, 'Name'), name, h('div', { style: 'margin-top:12px' }, h('button', { onclick: () => guard(async () => {
      const t = await api.call('discord.startThread', { channelId: c.id, messageId: m.id, name: name.value });
      close(); await loadTree(); hooks.goChannel(t.id);
    }) }, 'Create')));
    name.focus();
  };

  const emojiPicker = (anchor: HTMLElement, guildId: string, pick: (e: string) => void) => {
    document.querySelector('.emoji-pop')?.remove();
    const pop = h('div', { class: 'emoji-pop' });
    const r = anchor.getBoundingClientRect();
    pop.style.left = Math.min(r.left, window.innerWidth - 340) + 'px'; pop.style.top = Math.max(8, r.top - 190) + 'px';
    const done = (e: string) => { pop.remove(); pick(e); };
    pop.append(...EMOJIS.map(e => h('button', { class: 'ghost', onclick: () => done(e) }, e)));
    if (guildId) void api.call('discord.guildEmojis', { guildId }).then((list: any[]) =>
      pop.append(...list.map(e => h('button', { class: 'ghost', title: e.name, onclick: () => done(`${e.name}:${e.id}`) }, h('img', { class: 'emoji', src: `https://cdn.discordapp.com/emojis/${e.id}.webp?size=32` })))));
    document.body.append(pop);
    setTimeout(() => document.addEventListener('mousedown', function f(ev) { if (!pop.contains(ev.target as Node)) { pop.remove(); document.removeEventListener('mousedown', f); } }), 0);
  };

  /* ---------- selection & tree ---------- */
  const select = (id: string) => {
    const c = chIndex[id]; if (!c) return;
    tree.querySelectorAll('.ch.sel').forEach(x => x.classList.remove('sel'));
    tree.querySelector(`[data-ch="${id}"]`)?.classList.add('sel');
    if (c.type === 'voice') {
      currentText = ''; chatAppend = undefined; chatRender = undefined; roomChannel = id;
      const room = h('div', { class: 'voiceroom' }); main.replaceChildren(room); void renderRoom(room, c);
    } else if (c.type !== 'forum') void openText(c);
  };
  hooks.goChannel = select;

  const loadTree = async () => {
    tree.replaceChildren();
    const dms: any[] = await api.call('discord.dms').catch(() => []);
    const dmGroup = h('div', { class: 'group' });
    tree.append(h('div', { class: 'guild', onclick: () => dmGroup.classList.toggle('collapsed') }, h('span', { class: 'gi' }, icon('user', 13)), h('span', { class: 'gn' }, 'Direct messages'),
      h('button', { class: 'ghost tiny', title: 'Open a DM by user ID', onclick: (e: Event) => { e.stopPropagation(); dmDialog(); } }, icon('plus', 13))), dmGroup);
    for (const d of dms) { chIndex[d.id] = { id: d.id, name: d.name, type: 'dm', parent: '', guildId: '' }; dmGroup.append(chEl(d.id, d.name, 'user')); }
    const guilds: any[] = await guard(() => api.call('discord.guilds')) ?? [];
    guildOf = {};
    for (const g of guilds) {
      const group = h('div', { class: 'group' });
      tree.append(h('div', { class: 'guild', onclick: () => group.classList.toggle('collapsed') },
        g.icon ? h('img', { src: g.icon }) : h('span', { class: 'gi' }, g.name.slice(0, 1)), h('span', { class: 'gn' }, g.name), icon('chevron', 14)), group);
      const threadsOf = (pid: string) => g.channels.filter((t: any) => t.type === 'thread' && t.parentId === pid);
      let cat = '\u0000';
      for (const c of g.channels.filter((x: any) => x.type !== 'thread')) {
        chIndex[c.id] = { ...c, guildId: g.id }; guildOf[c.id] = g.id;
        if (c.parent !== cat) { cat = c.parent; if (cat) group.append(h('div', { class: 'cat' }, cat)); }
        group.append(chEl(c.id, c.name, c.type === 'text' ? 'hash' : c.type === 'forum' ? 'thread' : 'volume', c.type === 'forum'));
        for (const t of threadsOf(c.id)) { chIndex[t.id] = { ...t, guildId: g.id }; group.append(chEl(t.id, t.name, 'thread', false, true)); }
      }
    }
    if (currentText && chIndex[currentText]) tree.querySelector(`[data-ch="${currentText}"]`)?.classList.add('sel');
  };
  const chEl = (id: string, name: string, ic: string, header = false, nested = false) =>
    h('div', { class: 'ch' + (nested ? ' nested' : '') + (header ? ' forum' : ''), 'data-ch': id, onclick: () => select(id) }, icon(ic, 15), h('span', {}, name));

  const dmDialog = () => {
    const { body, close } = modal('Open a direct message');
    const id = h('input', { placeholder: 'User ID (Developer Mode → right-click user → Copy User ID)' }) as HTMLInputElement;
    body.append(h('label', {}, 'User ID'), id, h('div', { class: 'hint' }, 'Users must share a server with the bot and allow DMs.'),
      h('div', { style: 'margin-top:12px' }, h('button', { onclick: () => guard(async () => {
        const d = await api.call('discord.openDM', { userId: id.value }); close(); await loadTree(); chIndex[d.id] = { id: d.id, name: d.name, type: 'dm', parent: '', guildId: '' }; select(d.id);
      }) }, 'Open')));
    id.focus();
  };

  reloadTree = () => { void loadTree(); };

  renderDock();
  await loadTree();
  if (currentText && chIndex[currentText]) select(currentText);
  else if (V.channelId && chIndex[V.channelId]) select(V.channelId);
}
