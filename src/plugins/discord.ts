import {
  Client, GatewayIntentBits, ChannelType, Events, ActivityType, AttachmentBuilder, type Guild, type Message, type VoiceBasedChannel,
  type PresenceStatusData,
} from 'discord.js';
import {
  joinVoiceChannel, entersState, VoiceConnectionStatus, EndBehaviorType, createAudioPlayer, createAudioResource,
  StreamType, NoSubscriberBehavior, type VoiceConnection, type AudioPlayer,
} from '@discordjs/voice';
import { PassThrough } from 'stream';
import OpusScript from 'opusscript';
import type { Plugin, PluginContext } from '../core/types';

/**
 * Built-in Discord plugin: logs in as a bot, exposes guilds/channels/messages,
 * joins voice and (optionally) receives per-user audio.
 *
 * Voice is end-to-end encrypted (DAVE). @discordjs/voice handles the MLS
 * handshake via @snazzah/davey, so received Opus frames are already decrypted.
 *
 * Events emitted on the bus:
 *   discord.ready {id,username,avatar}   discord.closed
 *   discord.message {...}                voice.state {channelId, members}
 *   voice.pcm {userId, t, pcm}           (48 kHz, stereo, s16le, 20 ms frames)
 *   voice.ui-audio {userId, pcm}         (only while "listen" is on)
 */
let client: Client | undefined;
let conn: VoiceConnection | undefined;
let voiceChannel: VoiceBasedChannel | undefined;
let listen = false;
let messageContent = true;
let recording = false;
let player: AudioPlayer | undefined;
let pcmIn: PassThrough | undefined;
const active = new Set<string>();

/**
 * Serializable message for the UI. Mentions (<@id>, <#id>, <@&id>) are resolved
 * here so the renderer can show names; unknown users are fetched on demand.
 */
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
  return {
    id: m.id, channelId: m.channelId, authorId: m.author.id,
    author: m.member?.displayName ?? m.author.globalName ?? m.author.username,
    color: m.member && m.member.displayColor ? m.member.displayHexColor : '',
    bot: m.author.bot, avatar: m.author.displayAvatarURL({ size: 64 }), content: m.content,
    attachments: m.attachments.map(a => ({ name: a.name, url: a.url, type: a.contentType ?? '', size: a.size })),
    embeds: m.embeds.slice(0, 3).map(e => ({ title: e.title ?? '', description: e.description ?? '', url: e.url ?? '', color: e.hexColor ?? '', image: e.image?.url ?? e.thumbnail?.url ?? '' })),
    users, channels, roles, at: m.createdTimestamp, edited: !!m.editedTimestamp,
  };
}

function members(ch?: VoiceBasedChannel) {
  return ch ? ch.members.map(m => ({ id: m.id, name: m.displayName, bot: m.user.bot, avatar: m.displayAvatarURL({ size: 64 }) })) : [];
}

function channelsOf(g: Guild) {
  const me = g.members.me;
  return [...g.channels.cache.values()]
    .filter(c => c.type === ChannelType.GuildText || c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice)
    .filter(c => !me || c.permissionsFor(me)?.has('ViewChannel'))
    .sort((a, b) => ('position' in a ? a.position : 0) - ('position' in b ? b.position : 0))
    .map(c => ({
      id: c.id, name: c.name, parent: c.parent?.name ?? '',
      type: c.type === ChannelType.GuildText ? 'text' : 'voice',
    }));
}

async function login(token: string): Promise<Client> {
  const base = [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates, GatewayIntentBits.GuildMessages];
  for (const withContent of [true, false]) {
    const c = new Client({ intents: withContent ? [...base, GatewayIntentBits.MessageContent] : base });
    try {
      await c.login(token);
      await new Promise<void>(res => c.isReady() ? res() : c.once(Events.ClientReady, () => res()));
      messageContent = withContent;
      return c;
    } catch (e) {
      c.destroy();
      if (withContent && /disallowed intents/i.test(String((e as Error).message))) continue;
      throw e;
    }
  }
  throw new Error('Login failed');
}

export const discordPlugin: Plugin = {
  manifest: {
    id: 'discord', name: 'Discord bot', version: '0.1.0', builtin: true,
    description: 'Log in as a bot, browse servers and join voice channels.',
    requires: ['discord-bot'],
  },

  activate(ctx: PluginContext) {
    const { bus, log } = ctx;
    bus.on('recording.state', (s: { recording: boolean }) => { recording = s.recording; });

    // Deliver finished reports to a text channel (report.md attached, preview inline).
    bus.on('report.deliver', async (r: { channelId: string; file: string; text: string }) => {
      try {
        const ch = await client?.channels.fetch(r.channelId);
        if (!ch || !ch.isTextBased() || !('send' in ch)) throw new Error('Report channel is not available');
        const preview = r.text.length > 1500 ? r.text.slice(0, 1500) + '\n…' : r.text;
        await ch.send({ content: preview, files: [new AttachmentBuilder(r.file, { name: 'report.md' })] });
        bus.emit('pipeline', { dir: r.file.replace(/[\\/][^\\/]+$/, ''), stage: 'deliver', state: 'done', pct: 100, detail: 'Posted to Discord' });
      } catch (e) {
        bus.emit('pipeline', { dir: r.file.replace(/[\\/][^\\/]+$/, ''), stage: 'deliver', state: 'error', pct: 0, detail: String((e as Error).message ?? e) });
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
      stopSpeak();
      active.clear();
      conn?.destroy();
      conn = undefined; voiceChannel = undefined; listen = false;
      bus.emit('voice.state', { channelId: null, members: [], listening: false });
    };

    ctx.rpc('connect', async (a: { connectionId?: string; token?: string }) => {
      const token = a.token ?? (a.connectionId ? ctx.connections.secret(a.connectionId) : undefined);
      if (!token) throw new Error('No token');
      if (client) { leave(); await client.destroy(); client = undefined; }
      const c = await login(token.trim());
      client = c;
      c.on(Events.MessageCreate, async m => bus.emit('discord.message', await msgView(m)));
      c.on(Events.VoiceStateUpdate, () => {
        if (voiceChannel) bus.emit('voice.state', { channelId: voiceChannel.id, members: members(voiceChannel), listening: listen });
      });
      c.on(Events.ShardDisconnect, () => bus.emit('discord.closed'));
      const u = c.user!;
      const info = { id: u.id, username: u.username, avatar: u.displayAvatarURL({ size: 64 }), messageContent };
      bus.emit('discord.ready', info);
      return info;
    });

    ctx.rpc('disconnect', async () => {
      leave();
      await client?.destroy();
      client = undefined;
      bus.emit('discord.closed');
    });

    ctx.rpc('guilds', () => {
      if (!client) throw new Error('Not connected');
      return [...client.guilds.cache.values()].map(g => ({
        id: g.id, name: g.name, icon: g.iconURL({ size: 64 }), channels: channelsOf(g),
      }));
    });

    ctx.rpc('messages', async (a: { channelId: string }) => {
      const ch = await client?.channels.fetch(a.channelId);
      if (!ch || !ch.isTextBased()) return [];
      const list = await ch.messages.fetch({ limit: 50 });
      return Promise.all([...list.values()].reverse().map(msgView));
    });

    ctx.rpc('sendMessage', async (a: { channelId: string; content: string }) => {
      const text = (a.content ?? '').trim();
      if (!text) throw new Error('Message is empty');
      if (text.length > 2000) throw new Error('Discord limits messages to 2000 characters');
      const ch = await client?.channels.fetch(a.channelId);
      if (!ch || !ch.isTextBased() || !('send' in ch)) throw new Error('Cannot send to this channel');
      // @everyone/@here are deliberately not allowed to ping from here.
      await ch.send({ content: text, allowedMentions: { parse: ['users', 'roles'] } });
    });

    ctx.rpc('joinVoice', async (a: { channelId: string }) => {
      if (!client) throw new Error('Not connected');
      const ch = await client.channels.fetch(a.channelId);
      if (!ch || !ch.isVoiceBased()) throw new Error('Not a voice channel');
      leave();
      // Defaults: bot is self-muted (does not speak) and we only start decoding
      // audio when someone listens or records. daveEncryption is on by default.
      conn = joinVoiceChannel({
        channelId: ch.id, guildId: ch.guild.id, adapterCreator: ch.guild.voiceAdapterCreator,
        selfDeaf: false, selfMute: true,
      });
      voiceChannel = ch;
      try {
        await entersState(conn, VoiceConnectionStatus.Ready, 20_000);
      } catch (e) {
        leave();
        throw new Error('Could not join voice channel (check permissions)');
      }
      const receiver = conn.receiver;
      receiver.speaking.on('end', userId => bus.emit('voice.speaking', { userId, on: false }));
      receiver.speaking.on('start', userId => {
        bus.emit('voice.speaking', { userId, on: true });
        // Decoding costs CPU: only do it while someone listens or a recording runs.
        if (!(listen || recording)) return;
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
        stream.once('end', done);
        stream.once('error', done);
      });
      const st = { channelId: ch.id, name: ch.name, members: members(ch), listening: listen };
      bus.emit('voice.state', st);
      return st;
    });

    ctx.rpc('channelMembers', async (a: { channelId: string }) => {
      const ch = await client?.channels.fetch(a.channelId);
      return ch && ch.isVoiceBased() ? members(ch) : [];
    });

    ctx.rpc('leaveVoice', () => { leave(); });

    ctx.rpc('setListen', (a: { on: boolean }) => {
      listen = !!a.on;
      bus.emit('voice.state', { channelId: voiceChannel?.id ?? null, members: members(voiceChannel), listening: listen });
    });

    // --- Speak through the bot -------------------------------------------------
    // The UI streams microphone audio (48 kHz, stereo, s16le) in chunks. We feed
    // it into a raw PCM stream that the voice player encodes to Opus. The bot is
    // self-unmuted only while speaking.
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

    // --- Bot profile & presence -----------------------------------------------
    ctx.rpc('setPresence', (a: { status: PresenceStatusData; type: string; text: string; url?: string }) => {
      if (!client?.user) throw new Error('Not connected');
      const types: Record<string, ActivityType> = {
        playing: ActivityType.Playing, listening: ActivityType.Listening, watching: ActivityType.Watching,
        competing: ActivityType.Competing, streaming: ActivityType.Streaming, custom: ActivityType.Custom,
      };
      const activities = !a.text || a.type === 'none' ? [] : a.type === 'custom'
        ? [{ name: 'Custom Status', type: ActivityType.Custom, state: a.text }]
        : [{ name: a.text, type: types[a.type] ?? ActivityType.Playing, ...(a.type === 'streaming' && a.url ? { url: a.url } : {}) }];
      client.user.setPresence({ status: a.status || 'online', activities });
    });

    ctx.rpc('getProfile', async () => {
      if (!client?.user) throw new Error('Not connected');
      const app = await client.application!.fetch();
      const u = await client.user.fetch(true);
      return {
        username: u.username, avatar: u.displayAvatarURL({ size: 128 }), banner: u.bannerURL({ size: 512 }) ?? '',
        description: app.description ?? '',
      };
    });

    /** Each field is applied independently so one rate-limit does not block the rest. */
    ctx.rpc('setProfile', async (a: { username?: string; avatar?: string | null; banner?: string | null; description?: string }) => {
      if (!client?.user) throw new Error('Not connected');
      const results: Record<string, string> = {};
      const attempt = async (key: string, f: () => Promise<unknown>) => {
        try { await f(); results[key] = 'ok'; } catch (e) { results[key] = String((e as Error).message ?? e); }
      };
      if (a.username) await attempt('username', () => client!.user!.setUsername(a.username!));
      if (a.avatar !== undefined) await attempt('avatar', () => client!.user!.setAvatar(a.avatar ?? null));
      if (a.banner !== undefined) await attempt('banner', () => client!.user!.setBanner(a.banner ?? null));
      if (a.description !== undefined) await attempt('description', async () => { await client!.application!.edit({ description: a.description }); });
      return results;
    });

    ctx.rpc('voiceMemberName', async (a: { userId: string }) => {
      const m = voiceChannel?.members.get(a.userId);
      return m?.displayName ?? a.userId;
    });
  },

  async deactivate() {
    conn?.destroy();
    await client?.destroy();
    client = undefined;
  },
};

/** Resolve a display name for a user in the current voice channel. */
export function currentVoiceName(userId: string): string {
  return voiceChannel?.members.get(userId)?.displayName ?? userId;
}
