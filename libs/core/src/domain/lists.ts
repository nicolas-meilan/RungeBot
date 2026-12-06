export type ChatListItem = Record<string, unknown>;

/** Property the bot adds to every item: the time it was added, in milliseconds. */
export const CHAT_LIST_TIMESTAMP_FIELD = 'timestamp';

/** `null` turns the expiration off; `action` undefined keeps the current one. */
export type ChatListExpirationChange = null | { minutes: number; action?: string };

export type ExpiredChatListItem = {
  itemId: number;
  listName: string;
  action: string | null;
  item: ChatListItem;
};
