# BotLens

A desktop console for Discord bots. Log in with a bot token, browse servers and
channels the way your bot sees them, join voice (muted by default) and record
meetings. Everything beyond that is a plugin.

- **Connections** – saved bot tokens / API endpoints, encrypted with the OS keystore.
- **Voice receive with DAVE E2EE** – see [docs/VOICE.md](docs/VOICE.md).
- **Speak through the bot** – your microphone is streamed into the voice channel (bot un-mutes only while speaking).
- **Bot profile & presence** – status, activity (playing/listening/watching/competing/streaming/custom), avatar, banner, username, about-me.
- **Meeting recorder** – one WAV per speaker on a shared timeline, so transcripts and reports know who said what.
- **Optional plugins** – Whisper transcription and LLM report with 15 vendor presets: Anthropic, OpenAI, Google Gemini, DeepSeek,
  Azure OpenAI, xAI Grok, Mistral, Groq, OpenRouter, Together, Perplexity, Cohere, and local Ollama / LM Studio / vLLM.
- **Add-ons** – one-click local Whisper (whisper.cpp) that starts and stops with the app (Windows).
- **Settings page** – see and delete everything that is stored.

![Chat view](docs/img/chat.png)
![Voice room](docs/img/voice.png)

_Screenshots use built-in demo data (open the renderer with `#demo`)._

## Run
Requires [Node.js LTS](https://nodejs.org) and Windows (other OSes should work, untested).

Double-click `BotLens.bat` (first start installs and builds), or:

```
npm install
npm run dev
```

Portable exe: `npm run dist` (output in `release/`).

## Bot setup
1. Create an application at the Discord Developer Portal, add a bot, copy the token.
2. Enable *Message Content Intent* if you want to read message text (optional).
3. Invite the bot with *View Channel*, *Connect* (and *Read Message History*).

## Extending
Core = connection store + event bus + plugin host. Features are plugins that
talk over the bus. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Roadmap
See [docs/ROADMAP.md](docs/ROADMAP.md) for the audit of gaps and planned work.

## Responsible use
Read [POLICY.md](POLICY.md). Tell people when they are recorded.

## Credits
Built by Claude.

## License
[MIT](LICENSE)
