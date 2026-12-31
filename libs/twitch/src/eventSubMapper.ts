import { TwitchEvent } from '@runge-bot/core/domain/twitchEvent';

type EventPayload = Record<string, unknown>;

const asPayload = (value: unknown): EventPayload => (
  value && typeof value === 'object' && !Array.isArray(value) ? value as EventPayload : {}
);

const getString = (payload: EventPayload, key: string): string => (
  typeof payload[key] === 'string' ? payload[key] as string : ''
);

/** Translates an EventSub notification into a TwitchEvent. */
export const toTwitchEvent = (subscriptionType: unknown, event: unknown, messageId?: string): TwitchEvent => {
  const data = asPayload(event);
  return {
    type: typeof subscriptionType === 'string' ? subscriptionType.trim().toLowerCase() : '',
    ...(messageId ? { messageId } : {}),
    username: getString(data, 'user_name')
      || getString(data, 'from_broadcaster_user_name')
      || getString(data, 'broadcaster_user_name'),
    message: getString(data, 'user_input') || getString(data, 'message')
      // A resub carries its chat message as an object.
      || getString(asPayload(data.message), 'text'),
    rewardTitle: getString(asPayload(data.reward), 'title'),
    data,
  };
};
