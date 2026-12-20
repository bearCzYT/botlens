# Writing plugins

A plugin is a folder with `plugin.json` and a CommonJS `index.js` exporting `activate(ctx)` (and optionally `deactivate()`).
Catalogue plugins live in the [botlens-plugins](https://github.com/bearCzYT/botlens-plugins) repository; `registry.json` lists every file with its SHA-256.
The core downloads them to `<userData>/plugins/<id>`, verifies every file at install **and at every start**; a modified file blocks the plugin.
A folder copied in by hand runs only after you press *Trust* in the plugin manager.

## Manifest (`plugin.json`, API version 1)
`id`, `name`, `version`, `description`, `apiVersion`, plus optional:
- `ui.settings` – declarative settings (`boolean`, `text`, `select`, `connection`, `discord-channel`) rendered by the core.
- `ui.actions` / `ui.statusRpc` – buttons (with optional confirm text) and a status line.
- `connectionKinds` – new connection types with fields, secret fields and provider presets.
- `recordingStage` – adds a step (button + progress + output file) to every recording.
- `voiceControls` – adds buttons to the voice dock.

## Context (`ctx`)
`bus` (events), `rpc(name, fn)` (callable from the UI as `<id>.<name>`), `connections` (get/secret/create/remove), `settings` (get/set),
`call(name, args)` (use another plugin, e.g. `discord.sendMessage`, `report.complete`), `exporters.register({ id, label, fields, run })`, `outputDir`, `dataDir`, `log`.

## Events
`recording.finished`, `voice.pcm`, `pipeline {dir,stage,state,pct,detail}`, `transcript.ready`, `report.deliver`, `caption`, `settings.suggest`.

## Publishing
`npm run registry` in the plugin repo regenerates `registry.json`; CI fails if it is out of date.
