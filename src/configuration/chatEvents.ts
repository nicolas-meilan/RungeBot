export const TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE: Record<string, string> = {
  'channel.follow': 'onfollow',
  'channel.subscribe': 'onsub',
  'channel.subscription.gift': 'ongift',
  'channel.cheer': 'onbits',
  'channel.channel_points_custom_reward_redemption.add': 'onpowerup',
  'channel.raid': 'onraid',
  'channel.update': 'onchannelupdate',
  'stream.online': 'onstreamonline',
  'stream.offline': 'onstreamoffline',
};

export type ChatEventSourceType = 'eventsub' | 'powerup';

export const normalizeChatEventKey = (value: string): string => value.trim().toLowerCase();

export const getChatEventSourceType = (rawKey: string): {
  sourceType: ChatEventSourceType;
  eventKey: string;
} => {
  const eventKey = normalizeChatEventKey(rawKey);
  const subscriptionType = Object.entries(TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE)
    .find(([type, key]) => type === eventKey || key === eventKey)?.[0];

  if (subscriptionType) {
    return {
      sourceType: 'eventsub',
      eventKey: TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE[subscriptionType],
    };
  }

  return { sourceType: 'powerup', eventKey };
};
