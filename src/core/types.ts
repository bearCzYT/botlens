export const PLUGIN_API_VERSION = 1;

export type ConnectionKind = string;

/** Public view of a connection. Never contains the secret. */
export interface ConnectionInfo {
  id: string;
  kind: ConnectionKind;
  name: string;
  /** Non-secret settings: endpoint, model, vendor, cached bot username... */
  config: Record<string, string>;
  hasSecret: boolean;
  createdAt: number;
}

/* ---------- declarative UI contributed by plugins ---------- */

export type SettingField =
  | { key: string; label: string; type: 'boolean'; default?: boolean; hint?: string }
  | { key: string; label: string; type: 'text'; default?: string; placeholder?: string; hint?: string }
  | { key: string; label: string; type: 'select'; options: { value: string; label: string }[]; default?: string; hint?: string }
  | { key: string; label: string; type: 'connection'; kind: ConnectionKind; hint?: string }
  | { key: string; label: string; type: 'discord-channel'; hint?: string };

export interface PluginAction { id: string; label: string; rpc: string; confirm?: string; danger?: boolean; args?: Record<string, unknown> }

export interface ConnectionKindDef {
  kind: ConnectionKind;
  label: string;
  /** Fields of the connection form. `secret` fields are encrypted at rest. */
  fields: { key: string; label: string; placeholder?: string; secret?: boolean; optional?: boolean }[];
  presets?: { id: string; label: string; values: Record<string, string>; note?: string }[];
}

/** A step in the recording pipeline contributed by a plugin (shown in Recordings). */
export interface RecordingStage {
  id: string;
  label: string;
  /** File in the recording folder produced by this stage. */
  output: string;
  /** File that must exist before the stage can run (e.g. meeting.json, transcript.md). */
  needs: string;
  run: { label: string; rpc: string };
}

export interface VoiceControl { id: string; label: string; icon: string; rpc: string }

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  /** Plugin API version this plugin was written for. */
  apiVersion?: number;
  description?: string;
  /** Connection kinds the plugin needs (informational). */
  requires?: ConnectionKind[];
  /** Ids of other plugins this one calls into (shown as a hint in the plugin manager). */
  dependsOn?: string[];
  /** Fixed plugins (core functionality) cannot be disabled. */
  builtin?: boolean;
  ui?: {
    settings?: SettingField[];
    actions?: PluginAction[];
    /** RPC returning { text: string, state?: 'ok'|'warn'|'off' } shown at the top of the plugin panel. */
    statusRpc?: string;
  };
  connectionKinds?: ConnectionKindDef[];
  recordingStage?: RecordingStage;
  voiceControls?: VoiceControl[];
}

export type BusHandler = (payload: any) => void;

export interface EventBusApi {
  on(event: string, handler: BusHandler): () => void;
  emit(event: string, payload?: unknown): void;
}

export interface Logger {
  info(...a: unknown[]): void;
  warn(...a: unknown[]): void;
  error(...a: unknown[]): void;
}

/* ---------- exporters ---------- */

export interface ExportInput {
  dir: string;
  title: string;
  templateName: string;
  markdown: string;
  html: string;
}
export interface ExporterField { key: string; label: string; type: 'text' | 'password' | 'boolean'; placeholder?: string; default?: string }
export interface Exporter {
  id: string;
  label: string;
  description?: string;
  /** Per-export options asked in the export dialog. */
  fields?: ExporterField[];
  run(input: ExportInput, options: Record<string, string>): Promise<{ message: string; file?: string }>;
}

export interface PluginContext {
  apiVersion: number;
  bus: EventBusApi;
  log: Logger;
  /** Private folder for this plugin's files. */
  dataDir: string;
  /** Shared folder for user-facing output (recordings, transcripts, reports). */
  outputDir: string;
  /** Values of `manifest.ui.settings` (defaults applied). Call each time; do not cache. */
  settings: { get(): Record<string, any>; set(patch: Record<string, unknown>): void };
  connections: {
    list(kind?: ConnectionKind): ConnectionInfo[];
    get(id: string): ConnectionInfo | undefined;
    /** Decrypted secret. Only available in the main process, to plugins. */
    secret(id: string): string | undefined;
    create(input: { kind: ConnectionKind; name: string; config?: Record<string, string>; secret?: string }): ConnectionInfo;
    remove(id: string): boolean;
  };
  exporters: { register(e: Exporter): void };
  /** Expose a method callable from the UI as `<pluginId>.<name>`. */
  rpc(name: string, handler: (args: any) => unknown | Promise<unknown>): void;
  /** Call another enabled plugin's method, e.g. `call("discord.sendMessage", {...})`. */
  call(name: string, args?: unknown): Promise<unknown>;
}

export interface Plugin {
  manifest: PluginManifest;
  activate(ctx: PluginContext): void | Promise<void>;
  deactivate?(): void | Promise<void>;
}
