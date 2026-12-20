# BotLens

A desktop console for Discord bots. Log in with a bot token, browse servers and
channels the way your bot sees them, chat, join voice (muted by default) and record
meetings. **This repository is only the core**: everything else (transcription,
reports, PDF/e-mail export, live captions, local Whisper) is a plugin you install
from the [plugin catalogue](https://github.com/bearCzYT/botlens-plugins) inside the app, when you choose it.

## Core
- **Connections** – saved bot tokens / API endpoints, encrypted with the OS keystore.
- **Chat** – send messages, replies, reactions, threads, DMs, file attachments (paste/drag), rich **embeds** (author, title, fields, image, footer, colour), member list, clickable mentions.
- **Voice receive with DAVE E2EE** – see [docs/VOICE.md](docs/VOICE.md). Speak through the bot; recording start/stop is announced in the channel.
- **Meeting recorder** – one crash-safe WAV per speaker on a shared timeline, full-text search across transcripts and reports.
- **Bot profile & presence** – status, activity, avatar, banner, username, about-me.
- **Export templates** – your own Markdown templates; export to a file (core) or anywhere via exporter plugins.
- **Plugin manager** – install from the catalogue (SHA-256 verified), enable, configure, uninstall.
- **Settings page** – see and delete everything that is stored.

## Plugins (downloaded on demand)
`transcribe` (any OpenAI-compatible Whisper endpoint), `action-items`, `meeting-chat` (ask questions about your meetings in a Discord channel), `audio-post` (mix-down), `report` (15 LLM vendors incl. Anthropic, OpenAI, Gemini, DeepSeek, Azure, Grok, Mistral, Groq, OpenRouter, Ollama…),
`whisper-local` (one-click whisper.cpp), `captions` (live captions), `export-pdf`, `export-email`, `export-webhook`.
Writing your own: [docs/PLUGINS.md](docs/PLUGINS.md).

![Chat view](docs/img/chat.png)
![Voice room](docs/img/voice.png)

## Download
Grab **BotLens-Setup-x.y.z.exe** (installer, updates itself) or **BotLens-Portable-x.y.z.exe** from [Releases](https://github.com/bearCzYT/botlens/releases). No Node.js needed.
Verify with `SHA256SUMS.txt` from the same release. The builds are not code-signed, so Windows SmartScreen may warn: *More info → Run anyway*.
The installed app checks GitHub for updates on start and asks before downloading.

## Run from source
Requires [Node.js LTS](https://nodejs.org) and Windows (other OSes should work, untested).
**New here? See [docs/GETTING-STARTED.md](docs/GETTING-STARTED.md)** (install, bot setup, quick tour).
Double-click `BotLens.bat` (first start installs and builds), or `npm install && npm run dev`.
Portable exe: `npm run dist` (output in `release/`).

## Bot setup
1. Create an application at the Discord Developer Portal, add a bot, copy the token.
2. Enable *Message Content*, *Server Members* intents for full chat/member features (optional – BotLens falls back without them).
3. Invite the bot with *View Channel*, *Send Messages*, *Connect* (and *Read Message History*).

## More
[Getting started](docs/GETTING-STARTED.md) · [Architecture](docs/ARCHITECTURE.md) · [Plugins](docs/PLUGINS.md) · [Roadmap](docs/ROADMAP.md) · [Security](SECURITY.md) · [Policy](POLICY.md)

Tell people when they are recorded – read [POLICY.md](POLICY.md).

## Credits
Built by Claude.

## License
[MIT](LICENSE)
