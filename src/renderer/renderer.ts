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
  let page: 'servers' | 'plugins' | 'settings' = 'servers';
  function showApp(bot: { username: string; avatar: string; messageContent: boolean }) {
    const content = h('div', { class: 'body' });
    const navBtns: Record<string, HTMLElement> = {};
    const go = (p: typeof page) => {
      page = p;
      for (const [k, b] of Object.entries(navBtns)) b.className = k === p ? 'active' : '';
      if (p === 'servers') serversPage(content, bot.messageContent);
      if (p === 'plugins') pluginsPage(content);
      if (p === 'settings') settingsPage(content);
    };
    const nav = h('nav');
    for (const [k, label] of [['servers', 'Servers'], ['plugins', 'Plugins'], ['settings', 'Settings']] as const) {
      navBtns[k] = h('button', { onclick: () => go(k) }, label); nav.append(navBtns[k]);
    }
    const disconnect = h('button', { class: 'ghost', onclick: async () => { await api.call('discord.disconnect'); showLogin(); } }, 'Disconnect');
    root.replaceChildren(h('div', { class: 'shell' },
      h('header', {}, h('img', { src: bot.avatar }), h('b', {}, bot.username), h('span', { class: 'tag' }, 'bot'), nav, disconnect), content));
    go('servers');
    pushConfig();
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
    const micBtn = h('button', { class: 'ghost', disabled: true, title: 'Planned: send your microphone through the bot' }, '🎤 Speak through bot (planned)');
    const recBtn = h('button', { class: 'ghost', disabled: true }, '⏺ Start meeting recording') as HTMLButtonElement;
    const status = h('div', { class: 'hint' });
    let joined = false, listening = false, recording = false;
    const sync = () => {
      joinBtn.textContent = joined ? 'Leave channel' : 'Join channel';
      joinBtn.className = joined ? 'danger' : '';
      listenBtn.disabled = recBtn.disabled = !joined;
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
      members.replaceChildren(...(joined ? s.members : []).map((m: any) => h('span', {}, m.name)));
      sync();
    });
    on('recording.state', s => {
      recording = s.recording; sync();
      status.textContent = s.recording ? `Recording to ${s.dir}` : '';
    });
    on('recording.finished', r => { status.textContent = `Saved: ${r.dir}`; toast('Recording saved'); });
    on('transcript.ready', () => toast('Transcript ready'));
    on('report.ready', () => toast('Report ready'));
    el.replaceChildren(h('h3', {}, '🔊 ' + name), h('div', { class: 'row' }, joinBtn, listenBtn, micBtn, recBtn), members, status,
      h('div', { class: 'hint' }, 'The bot joins muted. Hearing and recording are off until you enable them. Tell participants they are being recorded.'));
    sync();
  }

  /* ---------------- plugins page ---------------- */
  const LS = {
    get: (k: string) => localStorage.getItem('botlens.' + k) ?? '',
    set: (k: string, v: string) => localStorage.setItem('botlens.' + k, v),
  };
  async function pushConfig() {
    for (const id of ['transcribe', 'report']) {
      const cid = LS.get(id + '.conn');
      if (cid) await api.call(id + '.configure', { connectionId: cid, auto: LS.get(id + '.auto') !== '0' }).catch(() => {});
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
        t.onchange = async () => { await guard(() => api.call('plugins.setEnabled', { id: p.id, on: t.checked })); pluginsPage(into); };
        box.append(h('label', { class: 'check' }, t, 'Enabled'));
        if (p.enabled && KIND[p.id]) box.append(await connPicker(p.id, KIND[p.id], () => pluginsPage(into)));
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
    return h('div', {}, h('label', {}, kind === 'stt' ? 'Transcription connection' : 'LLM connection'), sel,
      h('label', { class: 'check' }, auto, 'Run automatically after a recording'),
      newConnForm(kind, refresh));
  }

  function newConnForm(kind: string, done: () => void): HTMLElement {
    const f = (ph: string, type = 'text') => h('input', { placeholder: ph, type }) as HTMLInputElement;
    const name = f('Name'), endpoint = f(kind === 'stt' ? 'Endpoint (https://api.openai.com/v1 or http://localhost:8000/v1)' : 'Endpoint (empty = vendor default)');
    const model = f(kind === 'stt' ? 'Model (whisper-1)' : 'Model (e.g. claude-sonnet-5-5, gpt-5, llama3.1)');
    const key = f('API key (optional for local)', 'password'), lang = f('Language code (optional, e.g. cs)');
    const vendor = h('select', {}, ...['anthropic', 'openai', 'compatible'].map(v => h('option', { value: v }, v === 'compatible' ? 'OpenAI-compatible (Ollama, vLLM, LM Studio…)' : v))) as HTMLSelectElement;
    const d = h('details', {}, h('summary', {}, '+ New connection'));
    d.append(name, ...(kind === 'llm' ? [vendor] : []), endpoint, model, key, ...(kind === 'stt' ? [lang] : []),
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
