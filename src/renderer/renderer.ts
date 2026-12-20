// Renderer: plain TS (no bundler). Everything lives in one IIFE to avoid globals.
(() => {
  type Conn = { id: string; kind: string; name: string; config: Record<string, string>; hasSecret: boolean };
  const api = (window as any).botlens as {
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
      else if (v !== undefined && v !== false) (el as any)[k] = v;
    }
    for (const kid of kids) if (kid != null) el.append(kid);
    return el;
  }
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
    const btn = h('button', {}, 'Connect') as HTMLButtonElement;
    const newBox = h('div', {},
      h('label', {}, 'Token'), token,
      h('label', { class: 'check' }, save, 'Save this token (encrypted by the OS)'),
      h('div', { id: 'nameBox' }, h('label', {}, 'Name'), name));
    const refresh = () => {
      const isNew = !sel.value;
      newBox.style.display = isNew ? '' : 'none';
      (newBox.querySelector('#nameBox') as HTMLElement).style.display = save.checked ? '' : 'none';
    };
    sel.onchange = save.onchange = refresh; refresh();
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
    root.replaceChildren(h('div', { class: 'center' }, h('div', { class: 'card' },
      h('h1', {}, 'BotLens'), h('div', { class: 'mute' }, 'Connect to Discord as your bot'),
      h('label', {}, 'Connection'), sel, newBox, h('div', { style: 'margin-top:16px' }, btn), err,
      h('div', { class: 'hint' }, 'The token never leaves this computer except to Discord.'))));
  }

  /* ---------------- app shell ---------------- */
  let page: 'servers' | 'recordings' | 'profile' | 'plugins' | 'settings' = 'servers';
  function showApp(bot: { username: string; avatar: string; messageContent: boolean }) {
    const content = h('div', { class: 'body' });
    const navBtns: Record<string, HTMLElement> = {};
    const go = (p: typeof page) => {
      page = p;
      for (const [k, b] of Object.entries(navBtns)) b.className = k === p ? 'active' : '';
      if (p === 'servers') serversPage(content, bot.messageContent);
      if (p === 'recordings') recordingsPage(content);
      if (p === 'profile') profilePage(content);
      if (p === 'plugins') pluginsPage(content);
      if (p === 'settings') settingsPage(content);
    };
    const nav = h('nav');
    for (const [k, label] of [['servers', 'Servers'], ['recordings', 'Recordings'], ['profile', 'Bot profile'], ['plugins', 'Plugins & add-ons'], ['settings', 'Settings']] as const) {
      navBtns[k] = h('button', { onclick: () => go(k) }, label); nav.append(navBtns[k]);
    }
    const disconnect = h('button', { class: 'ghost', onclick: async () => { await api.call('discord.disconnect'); showLogin(); } }, 'Disconnect');
    root.replaceChildren(h('div', { class: 'shell' },
      h('header', {}, h('img', { src: bot.avatar }), h('b', {}, bot.username), h('span', { class: 'tag' }, 'bot'), nav, disconnect), content));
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
  on('discord.closed', () => { /* connection dropped */ });

  /* ---------------- servers page ---------------- */
  // Playback of bot's received audio (only while "listen" is on).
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

  async function serversPage(into: HTMLElement, messageContent: boolean) {
    const side = h('div', { class: 'side' });
    const msgs = h('div', { class: 'msgs' });
    const voice = h('div', { class: 'voice', style: 'display:none' });
    const main = h('div', { class: 'main' },
      messageContent ? null : h('div', { class: 'hint', style: 'padding:6px 16px' }, 'Message Content intent is off for this bot: message text from others is hidden.'),
      msgs, voice);
    into.replaceChildren(side, main);
    let curText = '';
    const guilds = await guard(() => api.call('discord.guilds')) ?? [];
    let selected = '';
    for (const g of guilds) {
      side.append(h('div', { class: 'guild' }, g.icon ? h('img', { src: g.icon }) : null, g.name));
      let cat = '\u0000';
      for (const c of g.channels) {
        if (c.parent !== cat) { cat = c.parent; if (cat) side.append(h('div', { class: 'cat' }, cat)); }
        const el = h('div', { class: 'ch' }, (c.type === 'text' ? '# ' : '🔊 ') + c.name);
        el.onclick = async () => {
          side.querySelectorAll('.ch.sel').forEach(x => x.classList.remove('sel'));
          el.classList.add('sel'); selected = c.id;
          if (c.type === 'text') {
            curText = c.id; voice.style.display = 'none';
            const list = await guard(() => api.call('discord.messages', { channelId: c.id })) ?? [];
            msgs.replaceChildren(...list.map(msgEl)); msgs.scrollTop = msgs.scrollHeight;
          } else { voicePanel(voice, c.id, c.name); }
        };
        side.append(el);
      }
    }
    on('discord.message', m => {
      if (m.channelId !== curText) return;
      msgs.append(msgEl(m)); msgs.scrollTop = msgs.scrollHeight;
    });
    void selected;
  }
  const msgEl = (m: any) => h('div', { class: 'msg' }, h('img', { src: m.avatar }),
    h('div', {}, h('div', {}, h('span', { class: 'a' }, m.author), h('span', { class: 't' }, new Date(m.at).toLocaleString())),
      h('div', { class: 'c' }, m.content || (m.attachments.length ? `[${m.attachments.join(', ')}]` : ''))));

  function voicePanel(el: HTMLElement, channelId: string, name: string) {
    el.style.display = '';
    const members = h('div', { class: 'members' });
    const joinBtn = h('button', {}, 'Join channel') as HTMLButtonElement;
    const listenBtn = h('button', { class: 'ghost', disabled: true }, '🎧 Listen through bot: off') as HTMLButtonElement;
    const micBtn = h('button', { class: 'ghost', disabled: true, title: 'Send your microphone to the voice channel through the bot' }, '🎤 Speak through bot: off') as HTMLButtonElement;
    let mic: { ctx: AudioContext; stream: MediaStream; node: ScriptProcessorNode } | undefined;
    const stopMic = async () => {
      if (!mic) return;
      const m = mic; mic = undefined;
      m.node.disconnect(); m.stream.getTracks().forEach(t => t.stop()); await m.ctx.close();
      await api.call('discord.speakStop').catch(() => {});
      sync();
    };
    micBtn.onclick = () => guard(async () => {
      if (mic) { await stopMic(); return; }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const ctx = new AudioContext({ sampleRate: 48000 });
      const src = ctx.createMediaStreamSource(stream);
      const node = ctx.createScriptProcessor(2048, 1, 1);
      await api.call('discord.speakStart');
      node.onaudioprocess = e => {
        const mono = e.inputBuffer.getChannelData(0);
        const out = new Int16Array(mono.length * 2);
        for (let i = 0; i < mono.length; i++) {
          const v = Math.max(-1, Math.min(1, mono[i])) * 32767;
          out[2 * i] = v; out[2 * i + 1] = v;
        }
        api.call('discord.speakChunk', new Uint8Array(out.buffer)).catch(() => {});
      };
      src.connect(node); node.connect(ctx.destination);
      mic = { ctx, stream, node };
      sync();
    });
    const recBtn = h('button', { class: 'ghost', disabled: true }, '⏺ Start meeting recording') as HTMLButtonElement;
    const status = h('div', { class: 'hint' });
    let joined = false, listening = false, recording = false;
    const sync = () => {
      joinBtn.textContent = joined ? 'Leave channel' : 'Join channel';
      joinBtn.className = joined ? 'danger' : '';
      listenBtn.disabled = recBtn.disabled = micBtn.disabled = !joined;
      micBtn.className = mic ? 'on' : 'ghost';
      micBtn.textContent = `🎤 Speak through bot: ${mic ? 'on' : 'off'}`;
      listenBtn.className = listening ? 'on' : 'ghost';
      listenBtn.textContent = `🎧 Listen through bot: ${listening ? 'on' : 'off'}`;
      recBtn.className = recording ? 'danger' : 'ghost';
      recBtn.textContent = recording ? '⏹ Stop recording' : '⏺ Start meeting recording';
    };
    joinBtn.onclick = () => guard(async () => {
      if (joined) { await api.call('discord.leaveVoice'); } else {
        joinBtn.disabled = true;
        try { await api.call('discord.joinVoice', { channelId }); } finally { joinBtn.disabled = false; }
      }
    });
    listenBtn.onclick = () => guard(() => api.call('discord.setListen', { on: !listening }));
    recBtn.onclick = () => guard(async () => {
      if (recording) await api.call('recorder.stop'); else await api.call('recorder.start', { channel: name });
    });
    on('voice.state', s => {
      joined = s.channelId === channelId; listening = joined && s.listening;
      if (!joined && mic) void stopMic();
      members.replaceChildren(...(joined ? s.members : []).map((m: any) => h('span', {}, m.name)));
      sync();
    });
    on('recording.state', s => {
      recording = s.recording; sync();
      status.textContent = s.recording ? `Recording to ${s.dir}` : '';
    });
    on('recording.finished', r => { status.textContent = `Saved: ${r.dir}`; toast('Recording saved – follow progress in the Recordings tab'); });
    on('pipeline', p => { if (p.stage !== 'record') status.textContent = `${p.stage}: ${p.state}${p.detail ? ' – ' + p.detail : ''}`; });
    on('transcript.ready', () => toast('Transcript ready'));
    on('report.ready', () => toast('Report ready'));
    el.replaceChildren(h('h3', {}, '🔊 ' + name), h('div', { class: 'row' }, joinBtn, listenBtn, micBtn, recBtn), members, status,
      h('div', { class: 'hint' }, 'The bot joins muted. Hearing and recording are off until you enable them. Tell participants they are being recorded.'));
    sync();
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

  showLogin();
})();
