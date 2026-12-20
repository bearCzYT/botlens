import { api, on } from './api.js';
import { toast } from './dom.js';

/** Voice state shared by every page; the dock/room views subscribe through `voiceHooks.refresh`. */
export const V = {
  channelId: null as string | null, name: '', members: [] as any[], listening: false, mic: false,
  recording: false, startedAt: 0, speakers: new Set<string>(), status: '', plugins: new Set<string>(),
};
export const voiceHooks: { refresh?: () => void } = {};
const refresh = () => voiceHooks.refresh?.();
let micHandle: { ctx: AudioContext; stream: MediaStream; node: ScriptProcessorNode } | undefined;

export async function stopMic() {
  if (!micHandle) return;
  const m = micHandle; micHandle = undefined;
  m.node.disconnect(); m.stream.getTracks().forEach(t => t.stop()); await m.ctx.close().catch(() => {});
  await api.call('discord.speakStop').catch(() => {});
  V.mic = false; refresh();
}

export async function toggleMic() {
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
  V.mic = true; refresh();
}

// Playback of the bot's received audio (only while "listen" is on).
let actx: AudioContext | undefined;
const nextAt: Record<string, number> = {};

export function initVoiceEvents() {
  on('voice.state', s => {
    V.channelId = s.channelId; V.members = s.members ?? []; V.listening = !!s.listening;
    if (s.name) V.name = s.name;
    if (!s.channelId) { V.speakers.clear(); void stopMic(); }
    refresh();
  });
  on('voice.speaking', p => {
    p.on ? V.speakers.add(p.userId) : V.speakers.delete(p.userId);
    document.querySelectorAll(`[data-uid="${p.userId}"]`).forEach(e => e.classList.toggle('speaking', p.on));
  });
  on('recording.state', s => { V.recording = s.recording; V.startedAt = s.startedAt ?? 0; if (s.recording) V.status = 'Recording…'; refresh(); });
  on('recording.finished', () => toast('Recording saved – follow progress in the Recordings tab'));
  on('pipeline', p => { if (p.stage !== 'record') { V.status = `${p.stage}: ${p.state}${p.detail ? ' – ' + p.detail : ''}`; refresh(); } });
  on('voice.speak', p => { V.mic = p.on; refresh(); });
  on('transcript.ready', () => toast('Transcript ready'));
  on('report.ready', () => toast('Report ready'));
  on('plugin.error', p => toast(`${p.plugin}: ${p.message}`, true));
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
}
