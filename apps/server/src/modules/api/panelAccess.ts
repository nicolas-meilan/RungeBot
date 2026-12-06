import type { ChannelAccess, PanelChannel } from '@twitch-bot/contracts/session';
import type { Repositories } from '@twitch-bot/core/domain/ports';
import type { PanelSession } from './panelSessions';

/**
 * What a panel user may manage: the channel they own, and the channels they moderate on Twitch that
 * let moderators in (allowModPanel).
 */
export class PanelAccess {
  constructor(private readonly repos: Repositories) {}

  async listChannels(session: PanelSession): Promise<PanelChannel[]> {
    const channels: PanelChannel[] = [];
    for (const broadcaster of await this.repos.channels.getChannels()) {
      const access = this.accessOf(session, broadcaster.id, broadcaster.twitchId);
      if (access) channels.push({ id: broadcaster.id, name: broadcaster.twitchUsername, access });
    }
    return channels;
  }

  /** The access of the session to a channel, or undefined (also for a channel that does not exist). */
  async accessTo(session: PanelSession, channelId: number): Promise<PanelChannel | undefined> {
    return (await this.listChannels(session)).find(({ id }) => id === channelId);
  }

  private accessOf(session: PanelSession, channelId: number, broadcasterTwitchId: string): ChannelAccess | undefined {
    if (broadcasterTwitchId === session.twitchId) return 'broadcaster';
    if (
      session.moderatedTwitchIds.includes(broadcasterTwitchId)
      && this.repos.channelSettings.getChannelSettings(channelId).allowModPanel
    ) return 'moderator';
    return undefined;
  }
}
