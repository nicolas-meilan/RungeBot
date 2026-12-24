import { ChatPort, ChatUser } from '../../domain/chat';
import { ChannelContext } from '../../domain/channel';

import logger from '../../utils/logger';
import { describeMusicCommands } from '../music/musicChat';

import {
  AI_MAX_QUEUE_SIZE,
  getAiMention,
  getAiMessages,
  AiOptions,
  isAiChatEnabled,
} from './aiConfig';
import {
  AiContextLimitError,
  AiModelCache,
  createAiModelCache,
  logAiRequestError,
  requestAiCompletion,
} from './aiClient';
import {
  createMentionedChat,
  executeAiCommand,
  sayAi,
} from './chatResponder';
import { ChannelQueue } from './channelQueue';
import {
  buildConversation,
  cleanAiMention,
  ConversationMemory,
  saveConversationResult,
} from './conversation';
import {
  AiResult,
  parseAiRawResult,
} from './types';

export type { AiCommand, AiResult } from './types';
export type { AiOptions } from './aiConfig';
export {
  createMentionedChat,
  formatAiResponseForChat,
  sayAi,
} from './chatResponder';

/**
 * The AI state of one channel: its request queue, its conversation memory, and what its AI server
 * said about its models. Each channel runtime owns one.
 */
export interface AiSession {
  queue: ChannelQueue;
  memory: ConversationMemory;
  models: AiModelCache;
  /** When the channel last accepted an AI mention. */
  lastReplyAt: number;
  /** Timeout and token logging of the deploy, the same for every channel. */
  options: AiOptions;
}

export const createAiSession = (options: AiOptions): AiSession => ({
  options,
  queue: new ChannelQueue(AI_MAX_QUEUE_SIZE),
  memory: { messages: [] },
  models: createAiModelCache(),
  lastReplyAt: 0,
});

const askAiInternal = async (
  session: AiSession,
  channel: ChannelContext,
  username: string,
  message: string,
): Promise<AiResult | undefined> => {
  const question = cleanAiMention(message, channel);
  if (!question) return;

  try {
    const content = await requestAiCompletion(
      channel,
      session.models,
      buildConversation(session.memory, channel, username, question, await describeMusicCommands(channel)),
      session.options,
    );
    if (!content) return;

    const parsed = parseAiRawResult(content);
    if (!parsed) logger.warn('AI returned an invalid response format');
    const result: AiResult = parsed || { answer: getAiMessages(channel).invalidResponse };
    // A declined request stays out of the memory, so it cannot steer the next answers.
    if (result.declined) {
      logger.info('AI declined to answer');
      return result;
    }

    saveConversationResult(session.memory, channel, username, question, result);
    return result;
  } catch (error) {
    if (error instanceof AiContextLimitError) {
      const result = { answer: getAiMessages(channel).contextLimit };
      saveConversationResult(session.memory, channel, username, question, result);
      return result;
    }

    logAiRequestError(error, session.options);
    return;
  }
};

export const askAi = askAiInternal;

export const askAiQueued = async (
  session: AiSession,
  channel: ChannelContext,
  username: string,
  message: string,
): Promise<AiResult | undefined> => {
  const queued = await session.queue.run(
    channel.name,
    () => askAiInternal(session, channel, username, message),
  );
  if (!queued.accepted) {
    logger.info(`AI request discarded because queue is full: ${channel.name}`);
    return;
  }

  return queued.value;
};

/** Whether a chat message goes to the AI: the channel set an AI server and the message has its trigger. */
export const isAiMention = (message: string, channel: ChannelContext): boolean => (
  isAiChatEnabled(channel) && message.toLowerCase().includes(getAiMention(channel).toLowerCase())
);

export const handleAiMention = async (
  session: AiSession,
  chat: ChatPort,
  channel: ChannelContext,
  user: ChatUser,
  message: string,
): Promise<void> => {
  if (!isAiChatEnabled(channel)) return;
  const cooldownMs = channel.repos.channelSettings.getChannelSettings(channel.id).aiCooldownSeconds * 1000;
  const now = Date.now();
  if (cooldownMs > 0 && now - session.lastReplyAt < cooldownMs) return;
  session.lastReplyAt = now;
  const username = user.username || 'chat';
  const result = await askAiQueued(session, channel, username, message);

  if (!result) {
    sayAi(chat, channel, username, getAiMessages(channel).noResponse);
    return;
  }

  if (result.declined) {
    sayAi(chat, channel, username, getAiMessages(channel).declined);
    return;
  }

  if (result.command) {
    await executeAiCommand(chat, createMentionedChat(chat, channel, username), channel, user, username, result.command);
    return;
  }

  if (result.answer) {
    logger.info(`AI answer: ${result.answer}`);
    sayAi(chat, channel, username, result.answer);
    return;
  }

  sayAi(chat, channel, username, getAiMessages(channel).noResponse);
};
