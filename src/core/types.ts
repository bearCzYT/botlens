export type ConnectionKind = 'discord-bot' | 'stt' | 'llm' | (string & {});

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

export interface PluginManifest {
  id: string;
  name: string;
  version: string;
  description?: string;
  /** Connection kinds the plugin needs (informational, shown in UI). */
  requires?: ConnectionKind[];
  /** Enabled automatically on first run. */
  defaultEnabled?: boolean;
  /** Fixed plugins (core functionality) cannot be disabled. */
  builtin?: boolean;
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

export interface PluginContext {
  bus: EventBusApi;
  log: Logger;
  /** Private folder for this plugin's files. */
  dataDir: string;
  /** Shared folder for user-facing output (recordings, transcripts, reports). */
  outputDir: string;
  connections: {
    list(kind?: ConnectionKind): ConnectionInfo[];
    get(id: string): ConnectionInfo | undefined;
    /** Decrypted secret. Only available in the main process, to plugins. */
    secret(id: string): string | undefined;
    create(input: { kind: ConnectionKind; name: string; config?: Record<string, string>; secret?: string }): ConnectionInfo;
    remove(id: string): boolean;
  };
  /** Expose a method callable from the UI as `<pluginId>.<name>`. */
  rpc(name: string, handler: (args: any) => unknown | Promise<unknown>): void;
}

export interface Plugin {
  manifest: PluginManifest;
  activate(ctx: PluginContext): void | Promise<void>;
  deactivate?(): void | Promise<void>;
}
