import type { BotInfo } from './types.js';

export const state = {
  bot: { id: '', username: '', avatar: '', messageContent: true, members: true } as BotInfo,
  page: 'servers' as 'servers' | 'recordings' | 'profile' | 'plugins' | 'settings',
};
