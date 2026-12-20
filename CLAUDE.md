# CLAUDE.md

Guidance for AI coding agents working on BotLens.

## Project
Electron + TypeScript desktop app. Core is small; features are plugins and
connections. See `docs/ARCHITECTURE.md`.

## Rules
- Keep the repo anonymous and generic: no real server names, user names,
  e-mails, tokens, IDs or paths from a developer's machine. Use placeholders.
- Never log or return secrets to the renderer. Secrets live only in the main process.
- Renderer has no Node access (contextIsolation on, nodeIntegration off).
- New features go in a plugin, not the core, unless the core API must grow.
- Conventional commits (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`).
- Small focused commits; run `npm run typecheck` and `npm test` first.
- Do not add dependencies without a reason noted in the commit message.
- Do not add AI co-author trailers to commits; commits use the repo owner's identity.

## Commands
- `npm run dev` – run app in development
- `npm run typecheck`, `npm test`
- `npm run dist` – build Windows installer/portable exe
