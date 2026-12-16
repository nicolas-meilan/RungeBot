import { ChatPort } from '../domain/chat';
import { ChannelContext } from '../domain/channel';
import { executeChatEventAction, sendEventActionResponse } from '../commandDispatcher';
import { TemplateRuntimeContext } from '../configuration/chatCommandVariables';
import { ExpiredChatListItem } from '../domain/lists';
import logger from '../utils/logger';
import { delay } from '../utils/system';

const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const ACTION_INTERVAL_MS = 1000;
const KEEP_ITEM_RESPONSE = 'false';
const REMOVE_ITEM_RESPONSE = 'true';

/** Runs an add/remove list action after its item has been stored or removed. */
export const runChatListAction = async (
  chat: ChatPort,
  channel: ChannelContext,
  action: string | null | undefined,
  listName: string,
  item: Record<string, unknown>,
): Promise<void> => {
  if (!action) return;
  try {
    const { response } = await executeChatEventAction({
      chat, channel, action, sendResponse: false,
      runtimeContext: {
        ITEM: item, LIST_NAME: listName, STREAM_IS_ONLINE: channel.stream.isOnline,
        BROADCASTER: channel.broadcaster.twitchUsername, TIMESTAMP: Date.now(),
        LIST: await channel.repos.chatLists.getChatListTemplateData(channel.id),
        USER: { username: channel.broadcaster.twitchUsername, displayName: channel.broadcaster.twitchUsername }, VALUE: '',
      } satisfies TemplateRuntimeContext,
    });
    if (response) sendEventActionResponse(chat, channel, response);
  } catch (error) {
    logger.error(`Failed to run list action for "${String(item.key)}" of "${listName}":`, error instanceof Error ? error.message : error);
  }
};

const expireItem = async (
  chat: ChatPort,
  channel: ChannelContext,
  { listName, action, item }: ExpiredChatListItem,
): Promise<boolean> => {
  if (!action) return true;
  const { response, endpointError } = await executeChatEventAction({
    chat,
    channel,
    action,
    sendResponse: false,
    runtimeContext: {
      ITEM: item,
      LIST_NAME: listName,
      STREAM_IS_ONLINE: channel.stream.isOnline,
      BROADCASTER: channel.broadcaster.twitchUsername,
      TIMESTAMP: Date.now(),
      LIST: await channel.repos.chatLists.getChatListTemplateData(channel.id),
      USER: { username: channel.broadcaster.twitchUsername, displayName: channel.broadcaster.twitchUsername },
      VALUE: '',
    } satisfies TemplateRuntimeContext,
  });
  const answer = response?.trim().toLowerCase();
  if (answer === REMOVE_ITEM_RESPONSE) return true;
  if (answer === KEEP_ITEM_RESPONSE || endpointError !== undefined) return false;
  if (response) sendEventActionResponse(chat, channel, response);
  return true;
};

/** Removes the expired items of one channel's lists once at start and then every day. */
export class ChatListExpiration {
  private checkInterval?: ReturnType<typeof setInterval>;
  private isChecking = false;

  public constructor(
    private readonly chat: ChatPort,
    private readonly channel: ChannelContext,
  ) {}

  public start(): void {
    this.stop();
    void this.check();
    this.checkInterval = setInterval(() => { void this.check(); }, CHECK_INTERVAL_MS);
  }

  public stop(): void {
    if (this.checkInterval) clearInterval(this.checkInterval);
    this.checkInterval = undefined;
  }

  private async check(): Promise<void> {
    const { chat, channel } = this;
    if (this.isChecking) return;
    this.isChecking = true;
    try {
      const expiredItems = await channel.repos.chatLists.getExpiredChatListItems(channel.id);
      if (expiredItems.length) logger.info(`Expired list items to process: ${expiredItems.length}`);
      for (const [index, expiredItem] of expiredItems.entries()) {
        if (index > 0) await delay(ACTION_INTERVAL_MS);
        const label = `"${String(expiredItem.item.key)}" of list "${expiredItem.listName}"`;
        try {
          if (await expireItem(chat, channel, expiredItem)) {
            await channel.services.lists.removeExpiredItem(channel.id, expiredItem.itemId);
            logger.info(`Expired list item ${label} removed.`);
          } else {
            logger.warn(`Expired list item ${label} kept: its action failed or answered false.`);
          }
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : 'Unknown list action error.';
          logger.error(`Failed to expire list item ${label}: ${errorMessage}`);
        }
      }
    } catch (error) {
      logger.error('Failed to check expired list items:', error);
    } finally {
      this.isChecking = false;
    }
  }
}
