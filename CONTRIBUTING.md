# Contributing

1. Fork, create a branch, make focused changes.
2. Prefer adding a plugin over changing the core.
3. Use conventional commits; run `npm run typecheck` and `npm test`.
4. Never commit tokens, recordings or personal data.
5. Open a PR describing what and why.

By contributing you agree your work is licensed under MIT.

## Releasing
1. Bump `version` in `package.json`, commit.
2. `git tag vX.Y.Z && git push origin vX.Y.Z` – the *Release* workflow builds the installer and portable exe, publishes them with `latest.yml` (SHA-512 used by the updater) and `SHA256SUMS.txt`.
3. Installed apps offer the update on next start.
