import tmi from 'tmi.js';

import { executeChatEventAction } from '../commandDispatcher';
import { TemplateRuntimeContext } from '../configuration/chatCommandVariables';
import { getConfiguredChatCommandOwnerTwitchId } from '../db/chatCommands';
import { getChatListTemplateData } from '../db/chatLists';
import { ChatTimer, getChatTimers } from '../db/chatTimers';
import Stream from '../Stream';
import logger from '../utils/logger';
import { getBroadcasterUsername } from '../utils/twitchUsername';

const BROADCAST_USERNAME = process.env.BROADCAST_USERNAME || '';

let timerChat: tmi.Client | undefined;
const scheduledTimers = new Map<string, ReturnType<typeof setInterval>>();

const runChatTimer = async (timer: ChatTimer): Promise<void> => {
  // Timers only speak while the stream is live, like the old follow/prime reminders.
  if (!timerChat || !Stream.shared.isOnline) return;

  try {
    await executeChatEventAction({
      chat: timerChat,
      channel: BROADCAST_USERNAME,
      action: timer.action,
      runtimeContext: {
        TIMER_NAME: timer.name,
        STREAM_IS_ONLINE: Stream.shared.isOnline,
        BROADCASTER: getBroadcasterUsername(),
        TIMESTAMP: Date.now(),
        LIST: await getChatListTemplateData(getConfiguredChatCommandOwnerTwitchId()),
        USER: { username: BROADCAST_USERNAME, displayName: BROADCAST_USERNAME },
        VALUE: '',
      } satisfies TemplateRuntimeContext,
    });
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown timer error.';
    logger.error(`Failed to execute chat timer "${timer.name}": ${errorMessage}`);
  }
};

const clearChatTimers = (): void => {
  scheduledTimers.forEach((interval) => clearInterval(interval));
  scheduledTimers.clear();
};

/**
 * Reloads every stored timer and restarts its interval. Called on startup and whenever a timer
 * is added or removed, so changes apply without restarting the bot.
 */
export const reloadChatTimers = async (): Promise<void> => {
  if (!timerChat) return;
  const timers = await getChatTimers(getConfiguredChatCommandOwnerTwitchId());
  clearChatTimers();
  for (const timer of timers) {
    scheduledTimers.set(
      timer.name,
      setInterval(() => { void runChatTimer(timer); }, timer.intervalMinutes * 60 * 1000),
    );
  }
  logger.info(`Chat timers scheduled: ${timers.map(({ name, intervalMinutes }) => `${name} (${intervalMinutes} min)`).join(', ') || 'none'}`);
};

export const startChatTimers = async (chat: tmi.Client): Promise<void> => {
  timerChat = chat;
  try {
    await reloadChatTimers();
  } catch (error) {
    logger.error('Failed to load chat timers:', error);
  }
};
