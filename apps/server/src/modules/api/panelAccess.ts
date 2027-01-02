import type { ChannelAccess, PanelChannel } from '@runge-bot/contracts/session';
import type { TwitchUser } from '@runge-bot/core/domain/accounts';
import type { Repositories } from '@runge-bot/core/domain/ports';
import type { PanelSession } from './panelSessions';

/**
 * What a panel user may manage: the channel they own, and the channels they moderate on Twitch that
 * let moderators in (allowModPanel).
 */
export class PanelAccess {
  constructor(private readonly repos: Repositories) {}

  async listChannels(session: PanelSession): Promise<AuthorizedPanelChannel[]> {
    return this.describe(session, await this.repos.channels.getChannels());
  }

  /** The access of the session to a channel, or undefined (also for a channel that does not exist). */
  async accessTo(session: PanelSession, publicId: string): Promise<AuthorizedPanelChannel | undefined> {
    const [broadcaster] = await this.repos.channels.getChannels({ publicId });
    return broadcaster && (await this.describe(session, [broadcaster]))[0];
  }

  /** One channel, to ask many sessions about it (canAccess) without reading it for each. */
  async findChannel(databaseId: number): Promise<TwitchUser | undefined> {
    return (await this.repos.channels.getChannels({ id: databaseId }))[0];
  }

  canAccess(session: PanelSession, { id, twitchId }: TwitchUser): boolean {
    return !!this.accessOf(session, id, twitchId);
  }

  /** The channels of `broadcasters` the session may manage, with their bot and whether they are ready. */
  private async describe(session: PanelSession, broadcasters: TwitchUser[]): Promise<AuthorizedPanelChannel[]> {
    const accessible = broadcasters.flatMap((broadcaster) => {
      const access = this.accessOf(session, broadcaster.id, broadcaster.twitchId);
      return access ? [{ broadcaster, access }] : [];
    });
    if (!accessible.length) return [];
    const ready = new Set((await this.repos.channels.getReadyChannels(accessible.map(({ broadcaster }) => broadcaster.id))).map(({ broadcaster }) => broadcaster.id));
    return Promise.all(accessible.map(async ({ broadcaster, access }) => ({
      id: broadcaster.publicId,
      databaseId: broadcaster.id,
      name: broadcaster.twitchUsername,
      access,
      bot: (await this.repos.channels.getChannelBot(broadcaster.twitchUsername))?.twitchUsername ?? null,
      broadcasterConnected: ready.has(broadcaster.id) || !!(await this.repos.tokens.loadAccountTokens(broadcaster.twitchId)),
      ready: ready.has(broadcaster.id),
    })));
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

/** Public channel data plus its internal database key, kept server-side only. */
export type AuthorizedPanelChannel = PanelChannel & { databaseId: number };
