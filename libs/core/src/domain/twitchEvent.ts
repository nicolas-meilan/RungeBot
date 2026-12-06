/** A Twitch notification (EventSub) as the core sees it. */
export interface TwitchEvent {
  /** Subscription type, lowercase, such as channel.follow. */
  type: string;
  /** Twitch message ID; a repeated delivery has the same one. */
  messageId?: string;
  /** Who triggered the event: the user, the raider, or the broadcaster. */
  username: string;
  /** What the user wrote: the redemption input or the cheer message. */
  message: string;
  /** Title of the redeemed reward; empty for other events. */
  rewardTitle: string;
  /** The event payload, untouched. Templates read it as {DATA}. */
  data: Record<string, unknown>;
}
