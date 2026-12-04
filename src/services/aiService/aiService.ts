import { ChatPort, ChatUser } from '../../domain/chat';
import { ChannelContext } from '../../domain/channel';

import logger from '../../utils/logger';

import {
  AI_CONTEXT_LIMIT_MESSAGE,
  AI_INVALID_RESPONSE_MESSAGE,
  AI_MAX_QUEUE_SIZE,
  getAiMention,
  AI_NO_RESPONSE_MESSAGE,
} from './aiConfig';
import {
  AiContextLimitError,
  logAiRequestError,
  requestAiCompletion,
} from './aiClient';
import {
  createMentionedChat,
  executeAiCommand,
  sayAi,
  sendAiAnswer,
} from './chatResponder';
import { ChannelQueue } from './channelQueue';
import {
  buildConversation,
  cleanAiMention,
  saveConversationResult,
} from './conversation';
import {
  AiResult,
  parseAiRawResult,
} from './types';

export type { AiCommand, AiResult } from './types';
export {
  createMentionedChat,
  formatAiResponseForChat,
  sayAi,
} from './chatResponder';

const aiQueue = new ChannelQueue(AI_MAX_QUEUE_SIZE);

const askAiInternal = async (
  channel: ChannelContext,
  username: string,
  message: string,
): Promise<AiResult | undefined> => {
  const question = cleanAiMention(message, channel);
  if (!question) return;

  try {
    const content = await requestAiCompletion(buildConversation(channel, username, question));
    if (!content) return;

    const parsed = parseAiRawResult(content);
    if (!parsed) logger.warn('AI returned an invalid response format');
    const result: AiResult = parsed
      ? { answer: parsed.answer, command: parsed.command }
      : { answer: AI_INVALID_RESPONSE_MESSAGE };

    saveConversationResult(channel, username, question, result);
    return result;
  } catch (error) {
    if (error instanceof AiContextLimitError) {
      const result = { answer: AI_CONTEXT_LIMIT_MESSAGE };
      saveConversationResult(channel, username, question, result);
      return result;
    }

    logAiRequestError(error);
    return;
  }
};

export const askAi = askAiInternal;

export const askAiQueued = async (
  channel: ChannelContext,
  username: string,
  message: string,
): Promise<AiResult | undefined> => {
  const queued = await aiQueue.run(
    channel.name,
    () => askAiInternal(channel, username, message),
  );
  if (!queued.accepted) {
    logger.info(`AI request discarded because queue is full: ${channel.name}`);
    return;
  }

  return queued.value;
};

export const isAiMention = (message: string, channel: ChannelContext): boolean => (
  message.toLowerCase().includes(getAiMention(channel).toLowerCase())
);

export const handleAiMention = async (
  chat: ChatPort,
  channel: ChannelContext,
  user: ChatUser,
  message: string,
): Promise<void> => {
  const username = user.username || 'chat';
  const result = await askAiQueued(channel, username, message);

  if (!result) {
    sayAi(chat, channel, username, AI_NO_RESPONSE_MESSAGE);
    return;
  }

  if (result.command) {
    await executeAiCommand(chat, createMentionedChat(chat, channel, username), channel, user, username, result);
    return;
  }

  if (result.answer) {
    sendAiAnswer(chat, channel, username, result.answer);
    return;
  }

  sayAi(chat, channel, username, AI_NO_RESPONSE_MESSAGE);
};
