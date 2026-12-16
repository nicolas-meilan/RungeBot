export type ChatListItem = Record<string, unknown>;

/** Property the bot adds to every item: the time it was added, in milliseconds. */
export const CHAT_LIST_TIMESTAMP_FIELD = 'timestamp';

/** A list as the panel shows it. `expiration` is null while its items do not expire. */
export type ChatListDetails = {
  name: string;
  isAvailable: boolean;
  denyDuplicateKeys: boolean;
  onAddAction: string | null;
  onRemoveAction: string | null;
  /** Internal row IDs aligned with `items`, used by the panel to address duplicate keys. */
  itemIds: number[];
  expiration: { minutes: number; action: string | null } | null;
  items: ChatListItem[];
};

/** `null` turns the expiration off; `action` undefined keeps the current one. */
export type ChatListExpirationChange = null | { minutes: number; action?: string };
export type ChatListSettingsChange = {
  denyDuplicateKeys?: boolean;
  onAddAction?: string;
  onRemoveAction?: string;
};

export type ExpiredChatListItem = {
  itemId: number;
  listName: string;
  action: string | null;
  item: ChatListItem;
};
