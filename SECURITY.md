# Security Policy

## Reporting
Report vulnerabilities privately via GitHub Security Advisories on this
repository. Do not open public issues containing exploit details or tokens.

## Scope notes
- Bot tokens and API keys are stored encrypted with the OS keystore
  (Electron `safeStorage`). Anyone with access to your OS account can use them.
- If a token leaks, reset it in the Discord Developer Portal immediately.
- The renderer is sandboxed; only an explicit IPC API is exposed.
