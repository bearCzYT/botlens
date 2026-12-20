# Security Policy

## Reporting
Report vulnerabilities privately via GitHub Security Advisories on this
repository. Do not open public issues containing exploit details or tokens.

## Scope notes
- Bot tokens and API keys are stored encrypted with the OS keystore
  (Electron `safeStorage`). Anyone with access to your OS account can use them.
- If a token leaks, reset it in the Discord Developer Portal immediately.
- The renderer is sandboxed; only an explicit IPC API is exposed.

## Plugin integrity
Plugins are downloaded only from the configured catalogue, every file is checked against a SHA-256 in `registry.json` before install and on every start.
Hand-copied plugins are untrusted until you approve them. Plugins run with the app's privileges – only install plugins you trust.

## Hardening notes (v0.3.1)
- The list of catalogue-installed files and hashes lives in the app's own state, not inside the plugin folder; extra or changed files block a plugin.
- "Trust" for hand-copied plugins hashes the whole folder.
- IPC arguments are validated (plugin ids, setting keys, folder paths, catalogue URL: https or localhost only).
- JSON state files are written atomically; a corrupt file is moved aside instead of overwritten.
- Messages written by plugins never ping users or roles.
Known limits: plugins run with the app's privileges; the transcription plugin reads each speaker's WAV into memory (very long meetings need several GB of RAM); embed/avatar images are loaded from https hosts chosen by message authors.
