# Architecture

BotLens = **one small core** + **connections** + **plugins**.

```
┌──────────────────────── Electron main process ────────────────────────┐
│  Core                                                                  │
│   ├─ ConnectionStore   saved connections (secrets encrypted via OS)    │
│   ├─ EventBus          typed pub/sub between core, plugins and UI      │
│   ├─ PluginHost        loads/enables/disables plugins, gives them API  │
│   └─ Settings          one place to list/delete everything stored      │
│                                                                        │
│  Connections (kind: "discord-bot", "llm", "stt", ...)                  │
│  Plugins                                                               │
│   ├─ discord-voice     joins voice, receives per-user audio (DAVE)     │
│   ├─ recorder          saves per-user tracks + mixed file              │
│   ├─ whisper (opt.)    transcription (local / API endpoint)            │
│   └─ report (opt.)     LLM report (Anthropic / OpenAI / Ollama / vLLM) │
└────────────────────────────────────────────────────────────────────────┘
          ▲ IPC (contextBridge, no node in renderer)
┌─────────┴──────────┐
│ Renderer (UI)      │  connect screen, bot view, plugins, settings
└────────────────────┘
```

## Concepts

- **Connection** – a named, saved set of credentials/config of a given `kind`
  (e.g. a Discord bot token, an LLM endpoint + key). Secrets are encrypted with
  Electron `safeStorage` (DPAPI on Windows) and never sent back to the UI.
- **Plugin** – a folder with `plugin.json` and an entry module. Plugins receive a
  `PluginContext` (event bus, connection access, data dir, logger) and can
  declare required connection kinds, settings, and UI panels.
- **Event bus** – plugins talk through events (`voice.audio`, `recording.finished`,
  `transcript.ready`, ...), not by importing each other.
- **Settings page** – lists every stored bot, token, connection and plugin
  setting with one-click delete.

## Plugin manifest (`plugin.json`)

```json
{
  "id": "recorder",
  "name": "Meeting recorder",
  "version": "0.1.0",
  "main": "index.js",
  "requires": ["discord-bot"],
  "provides": ["recording"]
}
```

## Voice receive and DAVE

Discord requires end-to-end encryption (DAVE) for voice since 2026-03-01.
Libraries must complete the MLS handshake to decrypt other users' audio.
We use `@discordjs/voice` with `@snazzah/davey`. Audio receive is not officially
documented by Discord, so it may break; see `docs/VOICE.md`.

## Recording layout and speaker attribution

Each recording is a folder under the output directory:

```
recordings/<timestamp>/
  <Name>-<userId>.wav   one track per speaker, 48 kHz stereo, silence-padded to a shared clock
  meeting.json          channel, start time, duration, tracks[{userId,name,file}]
  transcript.md         "[hh:mm:ss] **Name:** text", merged from all tracks by time
  report.md             LLM report; prompt includes participant list so statements are attributed
```

## Add-ons

An add-on is a plugin that also manages something outside the app (e.g. a local
server). `whisper-local` downloads whisper.cpp and a model on user request,
registers an `stt` connection and runs the server only while the app runs.

## v0.3 changes
- Core ships only `discord` and `recorder`. All other features are catalogue plugins (see [PLUGINS.md](PLUGINS.md)).
- Plugin API v1: manifest-driven UI (settings, actions, connection kinds, recording stages, voice controls), per-plugin settings store, exporters.
- Registry: SHA-256 verified install and verify-on-load; hand-copied plugins are untrusted until approved.
- Renderer is split into ES modules (`src/renderer/*.ts`, `pages/*.ts`) compiled by its own tsconfig; preferences live in the main-process KV store, not `localStorage`.
- Recorder is crash-safe: `meeting.json` is written at start, WAV headers are refreshed every 3 s and repaired on next start.
