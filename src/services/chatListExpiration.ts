import tmi from 'tmi.js';

import { executeChatEventAction, sendEventActionResponse } from '../commandDispatcher';
import { TemplateRuntimeContext } from '../configuration/chatCommandVariables';
import { getConfiguredChatCommandOwnerTwitchId } from '../db/chatCommands';
import { ExpiredChatListItem, getChatListTemplateData, getExpiredChatListItems, removeChatListItemById } from '../db/chatLists';
import Stream from '../Stream';
import logger from '../utils/logger';
import { delay } from '../utils/system';
import { getBroadcasterUsername } from '../utils/twitchUsername';

const BROADCAST_USERNAME = process.env.BROADCAST_USERNAME || '';
const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const ACTION_INTERVAL_MS = 1000;
const KEEP_ITEM_RESPONSE = 'false';
const REMOVE_ITEM_RESPONSE = 'true';

let checkInterval: ReturnType<typeof setInterval> | undefined;
let isChecking = false;

const expireItem = async (chat: tmi.Client, { listName, action, item }: ExpiredChatListItem): Promise<boolean> => {
  if (!action) return true;
  const { response, endpointError } = await executeChatEventAction({
    chat,
    channel: BROADCAST_USERNAME,
    action,
    sendResponse: false,
    runtimeContext: {
      ITEM: item,
      LIST_NAME: listName,
      STREAM_IS_ONLINE: Stream.shared.isOnline,
      BROADCASTER: getBroadcasterUsername(),
      TIMESTAMP: Date.now(),
      LIST: await getChatListTemplateData(getConfiguredChatCommandOwnerTwitchId()),
      USER: { username: BROADCAST_USERNAME, displayName: BROADCAST_USERNAME },
      VALUE: '',
    } satisfies TemplateRuntimeContext,
  });
  const answer = response?.trim().toLowerCase();
  if (answer === REMOVE_ITEM_RESPONSE) return true;
  if (answer === KEEP_ITEM_RESPONSE || endpointError !== undefined) return false;
  if (response) sendEventActionResponse(chat, BROADCAST_USERNAME, response);
  return true;
};

const checkExpiredListItems = async (chat: tmi.Client): Promise<void> => {
  if (isChecking) return;
  isChecking = true;
  try {
    const expiredItems = await getExpiredChatListItems(getConfiguredChatCommandOwnerTwitchId());
    if (expiredItems.length) logger.info(`Expired list items to process: ${expiredItems.length}`);
    for (const [index, expiredItem] of expiredItems.entries()) {
      if (index > 0) await delay(ACTION_INTERVAL_MS);
      const label = `"${String(expiredItem.item.key)}" of list "${expiredItem.listName}"`;
      try {
        if (await expireItem(chat, expiredItem)) {
          await removeChatListItemById(expiredItem.itemId);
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
    isChecking = false;
  }
};

export const startChatListExpiration = (chat: tmi.Client): void => {
  if (checkInterval) clearInterval(checkInterval);
  void checkExpiredListItems(chat);
  checkInterval = setInterval(() => { void checkExpiredListItems(chat); }, CHECK_INTERVAL_MS);
};
