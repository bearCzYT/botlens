# Receiving voice from a bot

Since 2026-03-01 Discord requires end-to-end encryption (DAVE, MLS-based) for
voice calls. The audio frames a bot receives are encrypted for call members,
so a library that only does the older transport decryption yields garbage.

## What BotLens does
1. `@discordjs/voice` joins the channel and completes the DAVE/MLS handshake
   through `@snazzah/davey` (bundled Rust/N-API implementation).
2. `receiver.subscribe(userId)` yields already-decrypted Opus packets.
3. Packets are decoded with `opusscript` (pure JS, no native toolchain) to
   48 kHz stereo PCM and published on the event bus as `voice.pcm`.
4. The recorder plugin writes one WAV per speaker, aligned to a common clock.

## Caveats
- Receiving audio is not documented by Discord; it may break without notice.
- The bot must have *View Channel* and *Connect* on the voice channel.
- Reading other users' messages needs the privileged *Message Content* intent
  (enable it in the Developer Portal). Without it the app still works.
- Recording people requires their consent. See POLICY.md.

## Alternatives if this ever breaks
- Rust: `songbird` (+ DAVE support) as a sidecar process.
- Go: libdave bindings. - Python: no maintained DAVE receive path at time of writing.
