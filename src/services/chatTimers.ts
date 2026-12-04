import { ChatPort } from '../domain/chat';
import { ChannelContext } from '../domain/channel';
import { executeChatEventAction } from '../commandDispatcher';
import { TemplateRuntimeContext } from '../configuration/chatCommandVariables';
import { getChatListTemplateData } from '../db/chatLists';
import { ChatTimer, getChatTimers } from '../db/chatTimers';
import logger from '../utils/logger';

// The chat and channel the timers speak in. A7 moves this state into a runtime per channel.
let timerChat: ChatPort | undefined;
let timerChannel: ChannelContext | undefined;
const scheduledTimers = new Map<string, ReturnType<typeof setInterval>>();

const runChatTimer = async (timer: ChatTimer): Promise<void> => {
  // Timers only speak while the stream is live, like the old follow/prime reminders.
  if (!timerChat || !timerChannel?.stream.isOnline) return;
  const channel = timerChannel;

  try {
    await executeChatEventAction({
      chat: timerChat,
      channel,
      action: timer.action,
      runtimeContext: {
        TIMER_NAME: timer.name,
        STREAM_IS_ONLINE: channel.stream.isOnline,
        BROADCASTER: channel.broadcaster.twitchUsername,
        TIMESTAMP: Date.now(),
        LIST: await getChatListTemplateData(channel.broadcaster.twitchId),
        USER: { username: channel.broadcaster.twitchUsername, displayName: channel.broadcaster.twitchUsername },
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
  if (!timerChat || !timerChannel) return;
  const timers = await getChatTimers(timerChannel.broadcaster.twitchId);
  clearChatTimers();
  for (const timer of timers) {
    scheduledTimers.set(
      timer.name,
      setInterval(() => { void runChatTimer(timer); }, timer.intervalMinutes * 60 * 1000),
    );
  }
  logger.info(`Chat timers scheduled: ${timers.map(({ name, intervalMinutes }) => `${name} (${intervalMinutes} min)`).join(', ') || 'none'}`);
};

export const startChatTimers = async (chat: ChatPort, channel: ChannelContext): Promise<void> => {
  timerChat = chat;
  timerChannel = channel;
  try {
    await reloadChatTimers();
  } catch (error) {
    logger.error('Failed to load chat timers:', error);
  }
};
