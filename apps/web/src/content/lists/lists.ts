import { z } from 'zod';
import { listSchema, type List } from '@runge-bot/contracts/channels';
import i18n from '../../i18n';

export const listListSchema = z.array(listSchema);

/** The property the bot adds to every item: when it was added, in milliseconds. */
export const TIMESTAMP_FIELD = 'timestamp';

export type ListItem = List['items'][number];

export const expirationLabel = (expiration: List['expiration']): string => {
  if (!expiration) return i18n.t('lists.expiration.never');
  const { minutes } = expiration;
  if (minutes % 1440 === 0) return i18n.t('lists.expiration.days', { count: minutes / 1440 });
  if (minutes % 60 === 0) return i18n.t('lists.expiration.hours', { count: minutes / 60 });
  return i18n.t('lists.expiration.minutes', { count: minutes });
};

/** The properties of the items besides key, value, and the timestamp, in order of appearance. */
export const extraFields = (items: ListItem[]): string[] => [...new Set(items.flatMap(Object.keys))]
  .filter((field) => field !== 'key' && field !== 'value' && field !== TIMESTAMP_FIELD);

export const cellText = (value: unknown): string => {
  if (value === undefined) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
};
