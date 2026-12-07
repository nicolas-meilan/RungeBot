import { z } from 'zod';
import { EVENTSUB_EVENT_KEYS, eventSchema } from '@twitch-bot/contracts/channels';

export const eventListSchema = z.array(eventSchema);

export type EventSource = 'eventsub' | 'powerup';

/** What each Twitch event is, as the README tells it. */
export const EVENT_LABELS: Record<typeof EVENTSUB_EVENT_KEYS[number], { label: string; when: string }> = {
  onfollow: { label: 'Follow', when: 'New follower.' },
  onsub: { label: 'Subscription', when: 'New subscription.' },
  ongift: { label: 'Gifted subs', when: 'Gifted subscriptions.' },
  onbits: { label: 'Bits', when: 'Bits cheered.' },
  onraid: { label: 'Raid', when: 'Incoming raid.' },
  onpowerup: { label: 'Any reward', when: 'Channel point redemptions without an action of their own.' },
  onpowerupclaim: { label: 'Every redemption', when: "Every channel point redemption, before the reward's own action." },
  onchannelupdate: { label: 'Channel update', when: 'Title or category changed.' },
  onstreamonline: { label: 'Stream starts', when: 'The stream went live.' },
  onstreamoffline: { label: 'Stream ends', when: 'The stream ended.' },
};

export const isEventSource = (value: string): value is EventSource => value === 'eventsub' || value === 'powerup';

export const eventLabel = (sourceType: EventSource, eventKey: string): string => (
  sourceType === 'eventsub' ? EVENT_LABELS[eventKey as keyof typeof EVENT_LABELS]?.label ?? eventKey : eventKey
);
