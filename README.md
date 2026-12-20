# BotLens

A desktop console for Discord bots. Log in with a bot token, browse servers and
channels the way your bot sees them, join voice (muted by default) and record
meetings. Everything beyond that is a plugin.

- **Connections** – saved bot tokens / API endpoints, encrypted with the OS keystore.
- **Voice receive with DAVE E2EE** – see [docs/VOICE.md](docs/VOICE.md).
- **Meeting recorder** – per-speaker WAV tracks on a shared timeline.
- **Optional plugins** – Whisper transcription and LLM report
  (Anthropic, OpenAI, or any OpenAI-compatible server such as Ollama or vLLM).
- **Settings page** – see and delete everything that is stored.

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

## Responsible use
Read [POLICY.md](POLICY.md). Tell people when they are recorded.

## Credits
Built by Claude (Anthropic) for buildnull.

## License
[MIT](LICENSE)
