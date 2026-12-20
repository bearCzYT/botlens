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
