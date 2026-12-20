import {
  Client, GatewayIntentBits, Partials, ChannelType, Events, ActivityType, AttachmentBuilder,
  type Guild, type Message, type VoiceBasedChannel, type PresenceStatusData, type APIEmbed, type TextBasedChannel,
} from 'discord.js';
import {
  joinVoiceChannel, entersState, VoiceConnectionStatus, EndBehaviorType, createAudioPlayer, createAudioResource,
  StreamType, NoSubscriberBehavior, type VoiceConnection, type AudioPlayer,
} from '@discordjs/voice';
import { PassThrough } from 'stream';
import * as path from 'path';
import OpusScript from 'opusscript';
import type { Plugin, PluginContext } from '../core/types';

/**
 * Built-in Discord plugin: logs in as a bot, exposes servers/channels/threads/DMs/messages,
 * sends messages (replies, files, embeds), reacts, joins voice and (optionally) receives audio.
 *
 * Voice is end-to-end encrypted (DAVE). @discordjs/voice handles the MLS handshake via
 * @snazzah/davey, so received Opus frames are already decrypted.
 *
 * Bus events: discord.ready/closed, discord.message, discord.messageUpdate, discord.messageDelete,
 * discord.channels (structure changed), voice.state, voice.speaking, voice.pcm, voice.ui-audio, voice.speak
 */
let client: Client | undefined;
let conn: VoiceConnection | undefined;
let voiceChannel: VoiceBasedChannel | undefined;
let listen = false;
let captions = false;
let recording = false;
let player: AudioPlayer | undefined;
let pcmIn: PassThrough | undefined;
const flags = { messageContent: true, members: true };
const active = new Set<string>();

async function msgView(m: Message) {
  const users: Record<string, string> = {};
  for (const x of m.content.matchAll(/<@!?(\d+)>/g)) {
    const id = x[1];
    if (users[id]) continue;
    const u = m.mentions.users.get(id) ?? client?.users.cache.get(id) ?? await client?.users.fetch(id).catch(() => undefined);
    users[id] = m.guild?.members.cache.get(id)?.displayName ?? u?.globalName ?? u?.username ?? 'unknown-user';
  }
  const channels: Record<string, { name: string; voice: boolean }> = {};
  for (const x of m.content.matchAll(/<#(\d+)>/g)) {
    const c = client?.channels.cache.get(x[1]);
    channels[x[1]] = { name: c && 'name' in c && c.name ? c.name : 'unknown-channel', voice: !!c?.isVoiceBased() };
  }
  const roles: Record<string, { name: string; color: string }> = {};
  for (const x of m.content.matchAll(/<@&(\d+)>/g)) {
    const r = m.guild?.roles.cache.get(x[1]);
    roles[x[1]] = { name: r?.name ?? 'unknown-role', color: r && r.color ? r.hexColor : '' };
  }
  let reply: { id: string; author: string; content: string } | undefined;
  if (m.reference?.messageId) {
    const ref = m.channel.messages.cache.get(m.reference.messageId) ?? await m.fetchReference().catch(() => undefined);
    reply = { id: m.reference.messageId, author: ref ? (ref.member?.displayName ?? ref.author.username) : 'unknown', content: ref?.content?.slice(0, 120) ?? '' };
  }
  return {
    id: m.id, channelId: m.channelId, authorId: m.author.id,
    author: m.member?.displayName ?? m.author.globalName ?? m.author.username,
    color: m.member && m.member.displayColor ? m.member.displayHexColor : '',
    bot: m.author.bot, avatar: m.author.displayAvatarURL({ size: 64 }), content: m.content,
    attachments: m.attachments.map(a => ({ name: a.name, url: a.url, type: a.contentType ?? '', size: a.size })),
    embeds: m.embeds.slice(0, 5).map(e => ({
      title: e.title ?? '', description: e.description ?? '', url: e.url ?? '', color: e.hexColor ?? '', image: e.image?.url ?? '', thumbnail: e.thumbnail?.url ?? '',
      author: e.author?.name ?? '', footer: e.footer?.text ?? '', fields: e.fields.map(f => ({ name: f.name, value: f.value, inline: !!f.inline })),
    })),
    reactions: m.reactions.cache.map(r => ({ emoji: { id: r.emoji.id ?? '', name: r.emoji.name ?? '?', animated: !!r.emoji.animated }, count: r.count, me: r.me })),
    reply, threadId: m.thread?.id ?? '',
    users, channels, roles, at: m.createdTimestamp, edited: !!m.editedTimestamp,
  };
}

function members(ch?: VoiceBasedChannel) {
  return ch ? ch.members.map(m => ({ id: m.id, name: m.displayName, bot: m.user.bot, avatar: m.displayAvatarURL({ size: 64 }) })) : [];
}

async function channelsOf(g: Guild) {
  const me = g.members.me;
  const visible = (c: any) => !me || c.permissionsFor(me)?.has('ViewChannel');
  const all = [...g.channels.cache.values()].filter(visible);
  const kind = (t: ChannelType) =>
    t === ChannelType.GuildText || t === ChannelType.GuildAnnouncement ? 'text'
      : t === ChannelType.GuildVoice || t === ChannelType.GuildStageVoice ? 'voice'
        : t === ChannelType.GuildForum || t === ChannelType.GuildMedia ? 'forum' : '';
  const out: { id: string; name: string; parent: string; type: string; parentId?: string }[] = all
    .filter(c => kind(c.type))
    .sort((a, b) => ('position' in a ? a.position : 0) - ('position' in b ? b.position : 0))
    .map(c => ({ id: c.id, name: c.name, parent: c.parent?.name ?? '', type: kind(c.type) }));
  try {
    const threads = await g.channels.fetchActiveThreads();
    for (const t of threads.threads.values()) if (t.parentId) out.push({ id: t.id, name: t.name, parent: '', type: 'thread', parentId: t.parentId });
  } catch { /* no permission */ }
  return out;
}

async function login(token: string): Promise<Client> {
  const base = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMessages,
    GatewayIntentBits.GuildMessageReactions, GatewayIntentBits.DirectMessages, GatewayIntentBits.DirectMessageReactions];
  // Privileged intents are optional: fall back when the Developer Portal has them disabled.
  const combos: [boolean, boolean][] = [[true, true], [true, false], [false, true], [false, false]];
  for (const [content, mem] of combos) {
    const c = new Client({
      intents: [...base, ...(content ? [GatewayIntentBits.MessageContent] : []), ...(mem ? [GatewayIntentBits.GuildMembers] : [])],
      partials: [Partials.Channel, Partials.Message, Partials.Reaction],
    });
    try {
      await c.login(token);
      await new Promise<void>(res => c.isReady() ? res() : c.once(Events.ClientReady, () => res()));
      flags.messageContent = content; flags.members = mem;
      return c;
    } catch (e) {
      c.destroy();
      if (/disallowed intents/i.test(String((e as Error).message))) continue;
      throw e;
    }
  }
  throw new Error('Login failed');
}

const ch = async (id: string): Promise<TextBasedChannel> => {
  const c = await client?.channels.fetch(id);
  if (!c || !c.isTextBased()) throw new Error('Not a text channel');
  return c;
};

function toEmbed(e: any): APIEmbed {
  const clean = (s: unknown) => (typeof s === 'string' && s.trim() ? s.trim() : undefined);
  const color = typeof e.color === 'string' && /^#?[0-9a-f]{6}$/i.test(e.color) ? parseInt(e.color.replace('#', ''), 16) : undefined;
  const out: APIEmbed = {
    title: clean(e.title), description: clean(e.description), url: clean(e.url), color,
    timestamp: e.timestamp ? new Date().toISOString() : undefined,
    author: clean(e.author?.name) ? { name: e.author.name, url: clean(e.author.url), icon_url: clean(e.author.icon_url) } : undefined,
    footer: clean(e.footer?.text) ? { text: e.footer.text, icon_url: clean(e.footer.icon_url) } : undefined,
    image: clean(e.image) ? { url: e.image } : undefined, thumbnail: clean(e.thumbnail) ? { url: e.thumbnail } : undefined,
    fields: (e.fields ?? []).filter((f: any) => clean(f.name) && clean(f.value)).slice(0, 25).map((f: any) => ({ name: f.name, value: f.value, inline: !!f.inline })),
  };
  if (JSON.stringify(out).length > 6000) throw new Error('Embed is too large (Discord limit is 6000 characters)');
  return out;
}

export const discordPlugin: Plugin = {
  manifest: {
    id: 'discord', name: 'Discord bot', version: '0.3.0', builtin: true, apiVersion: 1,
    description: 'Log in as a bot, browse servers, chat, join voice channels.',
    requires: ['discord-bot'],
    ui: { settings: [
      { key: 'announce', label: 'Announce recordings in the voice channel chat', type: 'boolean', default: true,
        hint: 'Posts a message when a meeting recording starts and stops, so everyone knows.' },
      { key: 'announceStart', label: 'Message when recording starts', type: 'text', default: '🔴 Recording has started.' },
      { key: 'announceStop', label: 'Message when recording stops', type: 'text', default: '⏹ Recording has stopped.' },
    ] },
    voiceControls: undefined,
  },

  activate(ctx: PluginContext) {
    const { bus, log } = ctx;

    const say = async (text: string) => {
      try { if (voiceChannel && text) await voiceChannel.send({ content: text, allowedMentions: { parse: [] } }); }
      catch (e) { log.warn('announce failed:', (e as Error).message); }
    };
    bus.on('recording.state', (s: { recording: boolean }) => {
      const was = recording; recording = s.recording;
      const o = ctx.settings.get();
      if (o.announce && was !== s.recording) void say(s.recording ? o.announceStart : o.announceStop);
    });
    bus.on('captions.state', (s: { on: boolean }) => { captions = s.on; });

    bus.on('report.deliver', async (r: { channelId: string; file: string; text: string }) => {
      const dir = path.dirname(r.file);
      try {
        const c = await ch(r.channelId);
        if (!('send' in c)) throw new Error('Report channel is not available');
        const preview = r.text.length > 1500 ? r.text.slice(0, 1500) + '\n…' : r.text;
        await c.send({ content: preview, files: [new AttachmentBuilder(r.file, { name: 'report.md' })], allowedMentions: { parse: [] } });
        bus.emit('pipeline', { dir, stage: 'deliver', state: 'done', pct: 100, detail: 'Posted to Discord' });
      } catch (e) {
        bus.emit('pipeline', { dir, stage: 'deliver', state: 'error', pct: 0, detail: String((e as Error).message ?? e) });
      }
    });

    const stopSpeak = () => {
      const was = !!pcmIn;
      pcmIn?.end(); pcmIn = undefined;
      player?.stop(true); player = undefined;
      if (conn && was) { try { conn.rejoin({ ...conn.joinConfig, selfMute: true }); } catch { /* ignore */ } }
      if (was) bus.emit('voice.speak', { on: false });
    };
    const leave = () => {
      stopSpeak(); active.clear();
      conn?.destroy();
      conn = undefined; voiceChannel = undefined; listen = false;
      bus.emit('voice.state', { channelId: null, members: [], listening: false });
    };
    const voiceState = () => ({ channelId: voiceChannel?.id ?? null, name: voiceChannel?.name, members: members(voiceChannel), listening: listen });

    function wire(c: Client) {
      const upd = async (m: any) => { try { const full = m.partial ? await m.fetch() : m; bus.emit('discord.messageUpdate', await msgView(full)); } catch { /* gone */ } };
      c.on(Events.MessageCreate, async m => bus.emit('discord.message', await msgView(m)));
      c.on(Events.MessageUpdate, (_o, m) => void upd(m));
      c.on(Events.MessageDelete, m => bus.emit('discord.messageDelete', { id: m.id, channelId: m.channelId }));
      c.on(Events.MessageReactionAdd, r => void upd(r.message));
      c.on(Events.MessageReactionRemove, r => void upd(r.message));
      c.on(Events.ThreadCreate, () => bus.emit('discord.channels'));
      c.on(Events.ThreadDelete, () => bus.emit('discord.channels'));
      c.on(Events.ChannelCreate, () => bus.emit('discord.channels'));
      c.on(Events.ChannelDelete, () => bus.emit('discord.channels'));
      c.on(Events.VoiceStateUpdate, () => { if (voiceChannel) bus.emit('voice.state', voiceState()); });
      c.on(Events.ShardDisconnect, () => bus.emit('discord.closed'));
    }

    ctx.rpc('connect', async (a: { connectionId?: string; token?: string }) => {
      const token = a.token ?? (a.connectionId ? ctx.connections.secret(a.connectionId) : undefined);
      if (!token) throw new Error('No token');
      if (client) { leave(); await client.destroy(); client = undefined; }
      const c = await login(token.trim());
      client = c; wire(c);
      const u = c.user!;
      const info = { id: u.id, username: u.username, avatar: u.displayAvatarURL({ size: 64 }), messageContent: flags.messageContent, members: flags.members };
      bus.emit('discord.ready', info);
      return info;
    });
    ctx.rpc('disconnect', async () => { leave(); await client?.destroy(); client = undefined; bus.emit('discord.closed'); });

    ctx.rpc('guilds', async () => {
      if (!client) throw new Error('Not connected');
      return Promise.all([...client.guilds.cache.values()].map(async g => ({ id: g.id, name: g.name, icon: g.iconURL({ size: 64 }), channels: await channelsOf(g) })));
    });

    ctx.rpc('dms', () => {
      if (!client) throw new Error('Not connected');
      return [...client.channels.cache.values()].filter(c => c.type === ChannelType.DM).map((c: any) => ({
        id: c.id, name: c.recipient?.globalName ?? c.recipient?.username ?? 'unknown', avatar: c.recipient?.displayAvatarURL({ size: 32 }) ?? '' }));
    });
    ctx.rpc('openDM', async (a: { userId: string }) => {
      const u = await client?.users.fetch(String(a.userId).trim());
      if (!u) throw new Error('User not found');
      const d = await u.createDM();
      return { id: d.id, name: u.globalName ?? u.username, avatar: u.displayAvatarURL({ size: 32 }) };
    });

    ctx.rpc('messages', async (a: { channelId: string; before?: string }) => {
      const c = await ch(a.channelId);
      if (c.isThread() && !c.joined && c.joinable) await c.join().catch(() => {});
      const list = await c.messages.fetch({ limit: 50, ...(a.before ? { before: a.before } : {}) });
      return Promise.all([...list.values()].reverse().map(msgView));
    });

    ctx.rpc('sendMessage', async (a: { channelId: string; content?: string; replyTo?: string; noMentions?: boolean; files?: { name: string; data: Uint8Array }[]; embeds?: any[] }) => {
      const text = (a.content ?? '').trim();
      const files = (a.files ?? []).slice(0, 10).map(f => new AttachmentBuilder(Buffer.from(f.data), { name: path.basename(f.name) }));
      const embeds = (a.embeds ?? []).slice(0, 10).map(toEmbed);
      if (!text && !files.length && !embeds.length) throw new Error('Message is empty');
      if (text.length > 2000) throw new Error('Discord limits messages to 2000 characters');
      const c = await ch(a.channelId);
      if (!('send' in c)) throw new Error('Cannot send to this channel');
      if (c.isThread() && !c.joined && c.joinable) await c.join().catch(() => {});
      // @everyone/@here are deliberately not allowed to ping from here.
      await c.send({
        content: text || undefined, files, embeds,
        // Messages written by plugins (LLM output!) must never ping anyone.
        allowedMentions: a.noMentions ? { parse: [], repliedUser: false } : { parse: ['users', 'roles'], repliedUser: true },
        ...(a.replyTo ? { reply: { messageReference: a.replyTo, failIfNotExists: false } } : {}),
      });
    });

    ctx.rpc('react', async (a: { channelId: string; messageId: string; emoji: string }) => {
      const m = await (await ch(a.channelId)).messages.fetch(a.messageId);
      const mine = m.reactions.cache.find(r => (r.emoji.id ? `${r.emoji.name}:${r.emoji.id}` : r.emoji.name) === a.emoji && r.me);
      if (mine) await mine.users.remove(client!.user!.id); else await m.react(a.emoji);
    });
    ctx.rpc('deleteMessage', async (a: { channelId: string; messageId: string }) => {
      const m = await (await ch(a.channelId)).messages.fetch(a.messageId);
      if (m.author.id !== client?.user?.id) throw new Error('Only the bot\'s own messages can be deleted here');
      await m.delete();
    });
    ctx.rpc('startThread', async (a: { channelId: string; messageId: string; name: string }) => {
      const m = await (await ch(a.channelId)).messages.fetch(a.messageId);
      const t = await m.startThread({ name: String(a.name).slice(0, 100) || 'Thread' });
      bus.emit('discord.channels');
      return { id: t.id, name: t.name };
    });

    ctx.rpc('members', async (a: { guildId: string }) => {
      const g = await client?.guilds.fetch(a.guildId);
      if (!g) throw new Error('Server not found');
      if (flags.members) await g.members.fetch().catch(() => {});
      const list = [...g.members.cache.values()].sort((x, y) => y.roles.highest.position - x.roles.highest.position || x.displayName.localeCompare(y.displayName));
      return { limited: !flags.members, members: list.slice(0, 500).map(m => ({
        id: m.id, name: m.displayName, bot: m.user.bot, avatar: m.displayAvatarURL({ size: 32 }),
        color: m.displayColor ? m.displayHexColor : '', role: m.roles.highest.name === '@everyone' ? '' : m.roles.highest.name })) };
    });
    ctx.rpc('guildEmojis', async (a: { guildId: string }) => {
      const g = await client?.guilds.fetch(a.guildId);
      return g ? [...g.emojis.cache.values()].map(e => ({ id: e.id, name: e.name ?? 'emoji', animated: !!e.animated })) : [];
    });

    ctx.rpc('joinVoice', async (a: { channelId: string }) => {
      if (!client) throw new Error('Not connected');
      const c = await client.channels.fetch(a.channelId);
      if (!c || !c.isVoiceBased()) throw new Error('Not a voice channel');
      leave();
      conn = joinVoiceChannel({ channelId: c.id, guildId: c.guild.id, adapterCreator: c.guild.voiceAdapterCreator, selfDeaf: false, selfMute: true });
      voiceChannel = c;
      try { await entersState(conn, VoiceConnectionStatus.Ready, 20_000); }
      catch { leave(); throw new Error('Could not join voice channel (check permissions)'); }
      // Kicked, moved or network loss: give Discord a moment to reconnect, otherwise clean up (this also stops a running recording).
      const mine = conn;
      mine.on(VoiceConnectionStatus.Disconnected, async () => {
        try {
          await Promise.race([entersState(mine, VoiceConnectionStatus.Signalling, 5_000), entersState(mine, VoiceConnectionStatus.Connecting, 5_000)]);
        } catch { if (conn === mine) { leave(); bus.emit('plugin.error', { plugin: 'discord', message: 'The bot was disconnected from the voice channel' }); } }
      });
      const receiver = conn.receiver;
      receiver.speaking.on('end', userId => bus.emit('voice.speaking', { userId, on: false }));
      receiver.speaking.on('start', userId => {
        bus.emit('voice.speaking', { userId, on: true });
        // Decoding costs CPU: only do it while someone listens, records or captions are on.
        if (!(listen || recording || captions)) return;
        if (active.has(userId) || !conn) return;
        active.add(userId);
        const dec = new OpusScript(48000, 2, OpusScript.Application.AUDIO);
        const stream = receiver.subscribe(userId, { end: { behavior: EndBehaviorType.AfterSilence, duration: 400 } });
        stream.on('data', (opus: Buffer) => {
          let pcm: Buffer;
          try { pcm = Buffer.from(dec.decode(opus)); } catch { return; }
          bus.emit('voice.pcm', { userId, t: Date.now(), pcm });
          if (listen) bus.emit('voice.ui-audio', { userId, pcm });
        });
        const done = () => { active.delete(userId); try { dec.delete(); } catch { /* ignore */ } };
        stream.once('end', done); stream.once('error', done);
      });
      const st = voiceState();
      bus.emit('voice.state', st);
      return st;
    });
    ctx.rpc('channelMembers', async (a: { channelId: string }) => {
      const c = await client?.channels.fetch(a.channelId);
      return c && c.isVoiceBased() ? members(c) : [];
    });
    ctx.rpc('leaveVoice', () => { leave(); });
    ctx.rpc('setListen', (a: { on: boolean }) => { listen = !!a.on; bus.emit('voice.state', voiceState()); });

    // Speak through the bot: UI streams mic audio (48 kHz, stereo, s16le); the bot un-mutes only while speaking.
    ctx.rpc('speakStart', async () => {
      if (!conn || !voiceChannel) throw new Error('Join a voice channel first');
      stopSpeak();
      pcmIn = new PassThrough();
      player = createAudioPlayer({ behaviors: { noSubscriber: NoSubscriberBehavior.Play } });
      player.play(createAudioResource(pcmIn, { inputType: StreamType.Raw }));
      conn.subscribe(player);
      conn.rejoin({ ...conn.joinConfig, selfMute: false });
      bus.emit('voice.speak', { on: true });
    });
    ctx.rpc('speakChunk', (a: Uint8Array) => { pcmIn?.write(Buffer.from(a)); });
    ctx.rpc('speakStop', () => stopSpeak());

    ctx.rpc('setPresence', (a: { status: PresenceStatusData; type: string; text: string; url?: string }) => {
      if (!client?.user) throw new Error('Not connected');
      const types: Record<string, ActivityType> = { playing: ActivityType.Playing, listening: ActivityType.Listening, watching: ActivityType.Watching,
        competing: ActivityType.Competing, streaming: ActivityType.Streaming, custom: ActivityType.Custom };
      const activities = !a.text || a.type === 'none' ? [] : a.type === 'custom'
        ? [{ name: 'Custom Status', type: ActivityType.Custom, state: a.text }]
        : [{ name: a.text, type: types[a.type] ?? ActivityType.Playing, ...(a.type === 'streaming' && a.url ? { url: a.url } : {}) }];
      client.user.setPresence({ status: a.status || 'online', activities });
    });
    ctx.rpc('getProfile', async () => {
      if (!client?.user) throw new Error('Not connected');
      const app = await client.application!.fetch();
      const u = await client.user.fetch(true);
      return { username: u.username, avatar: u.displayAvatarURL({ size: 128 }), banner: u.bannerURL({ size: 512 }) ?? '', description: app.description ?? '' };
    });
    ctx.rpc('setProfile', async (a: { username?: string; avatar?: string | null; banner?: string | null; description?: string }) => {
      if (!client?.user) throw new Error('Not connected');
      const results: Record<string, string> = {};
      const attempt = async (key: string, f: () => Promise<unknown>) => { try { await f(); results[key] = 'ok'; } catch (e) { results[key] = String((e as Error).message ?? e); } };
      if (a.username) await attempt('username', () => client!.user!.setUsername(a.username!));
      if (a.avatar !== undefined) await attempt('avatar', () => client!.user!.setAvatar(a.avatar ?? null));
      if (a.banner !== undefined) await attempt('banner', () => client!.user!.setBanner(a.banner ?? null));
      if (a.description !== undefined) await attempt('description', async () => { await client!.application!.edit({ description: a.description }); });
      return results;
    });
  },

  async deactivate() { conn?.destroy(); await client?.destroy(); client = undefined; },
};

/** Resolve a display name for a user in the current voice channel. */
export function currentVoiceName(userId: string): string {
  return voiceChannel?.members.get(userId)?.displayName ?? userId;
}
