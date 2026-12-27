import { sanitizeChatMessageText } from '../../utils/chatMessage';

/*
 * What the readers of songs share. The data of a page is found by its shape, not by its place, so it is still found when the page
 * is arranged in another way.
 */

export type Json = Record<string, unknown>;

export const isRecord = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);

/** Everything inside, itself first. */
export const inside = function* (node: unknown): Generator<Json | unknown[]> {
  if (Array.isArray(node)) yield node;
  else if (isRecord(node)) yield node;
  else return;
  for (const child of Object.values(node)) yield* inside(child);
};

export const valuesOf = (record: Json, key: RegExp): unknown[] => Object.keys(record).filter((name) => key.test(name)).map((name) => record[name]);

const MAX_TEXT_LENGTH = 200;
export const cleanText = (value: unknown): string => (
  typeof value === 'string' ? sanitizeChatMessageText(value).replace(/\s+/g, ' ').trim().slice(0, MAX_TEXT_LENGTH) : ''
);
