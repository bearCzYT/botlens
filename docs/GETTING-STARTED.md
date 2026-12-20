# Getting started

## 1. Install
1. Install [Node.js LTS](https://nodejs.org) (Windows 10/11).
2. Download this repository (`Code → Download ZIP`, or `git clone https://github.com/bearCzYT/botlens.git`).
3. Double-click **`BotLens.bat`**. The first start installs and builds everything (a few minutes); later starts are instant.
   Prefer a single file? Run `npm run dist` and use the portable exe from `release/`.

## 2. Create the bot (once)
1. Open the [Discord Developer Portal](https://discord.com/developers/applications) → **New Application** → **Bot** → **Reset Token** → copy it.
2. On the same page enable **Message Content Intent** and **Server Members Intent** (optional, but needed to read messages and list members).
3. **OAuth2 → URL Generator**: scope `bot`; permissions *View Channels, Send Messages, Read Message History, Embed Links, Attach Files, Add Reactions, Connect*. Open the generated URL and add the bot to your server.

## 3. First login
Paste the token, tick **Save this token** and name the connection. The token is encrypted with Windows (DPAPI) and never leaves your PC except to Discord. Next time just pick the saved connection.

## 4. Tour
| Tab | What it does |
| --- | --- |
| **Servers** | Browse channels as the bot. Text: reply, react, threads, attachments (paste/drop), embeds (▦ button), members (👥). Voice: *Join as bot*. |
| Voice dock (bottom left) | 🎧 listen through the bot · 🎤 speak through the bot · ⏺ record the meeting (the bot announces it in the channel). |
| **Recordings** | Every recording with its pipeline (record → transcript → report …), search, view, export, delete. |
| **Bot profile** | Status, activity, avatar, banner, name, about-me. |
| **Plugins & add-ons** | Install optional features from the catalogue and configure them. |
| **Settings** | See and delete every stored token/connection/setting. |

## 5. Meeting reports in 5 minutes
1. **Plugins** → install **Transcription**, **Meeting report** (and **Local Whisper** if you want free, offline transcription – it downloads whisper.cpp and a model after you confirm).
2. In *Transcription* pick/create a connection (OpenAI/Groq Whisper or *Local Whisper*). In *Meeting report* create an **LLM** connection (choose a provider preset, paste the API key, pick the channel where reports are posted).
3. Join a voice channel → press ⏺ → talk → press ⏹. Open **Recordings** and watch the progress; the report appears (and is posted to the channel you chose).

## 6. More plugins
Action items, *Ask your meetings* (a chat channel where the bot answers from your transcripts), audio mix-down, live captions, PDF/e-mail/webhook export. Each plugin's settings (including which Discord channel it uses) are on its card in **Plugins & add-ons**.

## Troubleshooting
- *Disallowed intents* – enable the intents in the Developer Portal (BotLens also works without them, with limits).
- *No audio recorded* – the bot needs **Connect** permission; recording only starts when someone speaks.
- *Catalogue can't load* – check your internet connection; the catalogue is on GitHub (`bearCzYT/botlens-plugins`).
