export type Conn = { id: string; kind: string; name: string; config: Record<string, string>; hasSecret: boolean };

export type SettingField =
  | { key: string; label: string; type: 'boolean'; default?: boolean; hint?: string }
  | { key: string; label: string; type: 'text'; default?: string; placeholder?: string; hint?: string }
  | { key: string; label: string; type: 'select'; options: { value: string; label: string }[]; default?: string; hint?: string }
  | { key: string; label: string; type: 'connection'; kind: string; hint?: string }
  | { key: string; label: string; type: 'discord-channel'; hint?: string };

export type PluginInfo = {
  id: string; name: string; version: string; description?: string; builtin?: boolean; enabled: boolean; external: boolean;
  untrusted: boolean; tampered: boolean; error?: string; requires?: string[]; dependsOn?: string[];
  ui?: { settings?: SettingField[]; actions?: { id: string; label: string; rpc: string; confirm?: string; danger?: boolean }[]; statusRpc?: string };
  recordingStage?: { id: string; label: string; output: string; needs: string; run: { label: string; rpc: string } };
  voiceControls?: { id: string; label: string; icon: string; rpc: string }[];
  connectionKinds?: unknown[];
};

export type KindDef = {
  kind: string; label: string;
  fields: { key: string; label: string; placeholder?: string; secret?: boolean; optional?: boolean }[];
  presets?: { id: string; label: string; values: Record<string, string>; note?: string }[];
};

export type Maps = {
  users: Record<string, string>;
  channels: Record<string, { name: string; voice: boolean }>;
  roles: Record<string, { name: string; color: string }>;
};

export type Msg = {
  id: string; channelId: string; authorId: string; author: string; color: string; bot: boolean; avatar: string; content: string;
  attachments: { name: string; url: string; type: string; size: number }[];
  embeds: { title: string; description: string; url: string; color: string; image: string; thumbnail: string; author: string; footer: string; fields: { name: string; value: string; inline: boolean }[] }[];
  reactions: { emoji: { id: string; name: string; animated: boolean }; count: number; me: boolean }[];
  reply?: { id: string; author: string; content: string };
  threadId: string; at: number; edited: boolean;
} & Maps;

export type Channel = { id: string; name: string; type: string; parent: string; parentId?: string; guildId: string };

export type BotInfo = { id: string; username: string; avatar: string; messageContent: boolean; members: boolean };

export type Recording = {
  dir: string; channel: string; startedAt: number; durationMs: number; speakers: string[]; recovered: boolean; files: string[]; live: boolean;
};
