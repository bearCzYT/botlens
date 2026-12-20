# Status, gaps and roadmap

An honest audit of what BotLens is today, where it is weak, and what would make it better.
Priorities: **P0** correctness/safety, **P1** big value, **P2** nice to have.

## What exists (v0.2)
| Area | State |
|---|---|
| Connections | Discord bot tokens, STT and LLM endpoints; secrets encrypted with OS keystore; list/delete page |
| Discord view | Servers/channels, message history, live messages, sending, rendered mentions (user/role/channel/emoji/timestamp), basic markdown |
| Voice | Join muted, DAVE-capable receive, listen in app, speak through bot, speaking indicators |
| Recording | Per-speaker WAV on a shared clock, `meeting.json`, recordings browser |
| Pipeline | Local/remote Whisper, LLM report (15 vendor presets), optional post to a Discord channel, live progress |
| Bot profile | Status, activity, avatar, banner, username, about-me |
| Add-ons | One-click local Whisper (whisper.cpp), tied to app lifecycle |
| Tooling | TypeScript, unit tests for core, CI, portable exe |

## Compared with existing recorders (e.g. Craig)
Craig (multi-track, separate file per speaker, download page, 6 h limit, cloud storage export) is the reference.
BotLens matches the per-speaker model and adds transcripts/reports and a local-first design.
It lacks: slash-command control (`/record`, `/stop`), a headless mode, compressed output formats,
mixdown export, and cloud export. See below.

## P0 – correctness and safety
1. **Download integrity.** The Whisper add-on downloads binaries and models without checksum or signature
   verification. Pin versions and verify SHA-256 (published by upstream) before extracting/running.
2. **External plugins run with full Node privileges.** Loading `<data>/plugins/*` is arbitrary code execution.
   Needs an explicit "I trust this plugin" prompt, a permission manifest, and ideally a worker/utility process.
3. **Crash safety of recordings.** WAV headers are written at stop; a crash leaves 0-length headers.
   Write periodic header updates or add a recovery tool (infer length from file size).
4. **Consent.** No built-in announcement. Add: auto-post "this channel is being recorded" when recording starts,
   a visible indicator for participants (bot nickname/status), and a retention policy with auto-delete.
5. **Large inputs.** OpenAI-style APIs cap uploads (25 MB); long meetings exceed it. Needs chunking
   (VAD-based split) and a map-reduce summariser for transcripts that exceed the model context.
6. **Whisper hallucinations on silence.** Add VAD/silence trimming before transcription; skip near-empty tracks.
7. **Unsigned binaries.** The portable exe triggers SmartScreen. Code-sign releases; publish checksums.
8. **Dependency hygiene.** Caret ranges; add lockfile review, `npm audit` in CI, Dependabot.

## P1 – high value features
- **Headless/daemon mode** (tray icon or `--headless`): recordings should not stop when the window closes. A Docker image for servers.
- **Slash commands & triggers:** `/record start|stop`, auto-join when N people are present, scheduled recordings.
- **Live captions** and live summary in the UI while the meeting runs (streaming STT).
- **Search across transcripts**, transcript viewer with audio playback synced to text, edit speaker names.
- **Report templates** (stand-up, interview, sales call, incident), language selection, action-item extraction to JSON.
- **Export/integrations:** Markdown/PDF/DOCX, e-mail, Slack/Teams webhook, Notion/Confluence/Jira, Google Drive.
- **MCP server** exposing recordings/transcripts so AI agents can query meetings.
- **Output formats:** FLAC/Opus (WAV is ~10 MB/min/speaker stereo), optional mono, mixdown track.
- **Message UI:** replies, reactions, threads, forum channels, edit/delete, attachments upload, member list, DMs,
  pagination of history, unread markers, search.
- **Voice UI:** per-user volume, microphone/output device pickers, push-to-talk, level meters, soundboard, Stage channels.

## P1 – engineering
- **Renderer structure.** One 700-line file with manual DOM. Split into modules and adopt a small framework
  (Preact/Svelte) plus a bundler once the UI grows; add component tests.
- **Plugin API v1.** Versioned API, plugins contributing UI panels/settings schema, permissions, lifecycle docs,
  a template repo and a catalogue/installer (the add-on system is the first step).
- **State.** Plugin selections currently live in `localStorage`; move to a main-process settings store with schema.
- **i18n.** UI is English only; add Czech and a translation layer.
- **Tests.** Only core is unit-tested. Add integration tests with a mocked Discord gateway, recorder timing tests,
  and Playwright-for-Electron smoke tests (the `#demo` mode is a start).
- **Auto-update** and release pipeline (tag → build → signed artifacts → GitHub Release).
- **Cross-platform:** the add-on installer is Windows-only; macOS/Linux builds and paths untested.

## Known technical limitations
- Discord does not document voice **receive**; it can break on protocol changes. A fallback sidecar (Rust `songbird`) is possible.
- One voice connection per guild per bot (Discord restriction); the app joins one channel at a time.
- Opus decoding is pure JS (`opusscript`): fine for a handful of speakers, heavy for large rooms.
  Decoding now only runs while listening or recording; a native decoder would scale better.
- Packet loss is not concealed; gaps become silence. Speaker names are captured at their first packet,
  so mid-meeting nickname changes are not reflected.
- The bot's own speech is not recorded.
- Reading others' message text needs the privileged Message Content intent.
- Token entry passes through the renderer once at login; it is not stored there.

## Suggested next milestones
1. **0.3 Trust:** checksum-verified add-ons, consent announcement, crash-safe WAV, plugin trust prompt.
2. **0.4 Reliability:** headless mode, chunked transcription, map-reduce reports, FLAC output.
3. **0.5 Workflow:** slash commands, templates, exports, transcript search/player.
4. **0.6 Platform:** plugin API v1, UI framework, i18n, signed auto-updating releases.

## Status (v0.3)
Done: recording announcement, crash-safe recorder, transcript search, live captions (plugin), export templates + PDF/e-mail/webhook exporters (plugins),
verified plugin install, chat replies/reactions/threads/DMs/attachments/members/embeds, modular renderer, intent fallback.
Deliberately skipped for now: headless mode, FLAC export (lossless, ≈½ WAV size), MCP server (lets AI assistants query recordings), auto-delete retention.
