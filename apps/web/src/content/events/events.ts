import { z } from 'zod';
import { EVENTSUB_EVENT_KEYS, eventSchema } from '@runge-bot/contracts/channels';
import i18n from '../../i18n';

export const eventListSchema = z.array(eventSchema);

export type EventSource = 'eventsub' | 'powerup';

type EventSubKey = typeof EVENTSUB_EVENT_KEYS[number];

const isEventSubKey = (key: string): key is EventSubKey => (EVENTSUB_EVENT_KEYS as readonly string[]).includes(key);

/** What a Twitch event is called, as the README tells it. */
export const eventSubLabel = (eventKey: EventSubKey): string => i18n.t(`events.labels.${eventKey}.label`);

/** When a Twitch event happens. */
export const eventSubWhen = (eventKey: string): string | undefined => (
  isEventSubKey(eventKey) ? i18n.t(`events.labels.${eventKey}.when`) : undefined
);

export const isEventSource = (value: string): value is EventSource => value === 'eventsub' || value === 'powerup';

export const eventLabel = (sourceType: EventSource, eventKey: string): string => (
  sourceType === 'eventsub' && isEventSubKey(eventKey) ? eventSubLabel(eventKey) : eventKey
);
