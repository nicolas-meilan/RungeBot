import {
  getAiMention,
  getAiSettings,
  getSystemPrompt,
} from './aiConfig';
import { ChannelContext } from '../../domain/channel';
import type { MusicCommandInfo } from '../music/musicChat';
import { AiResult, ChatMessage, MemoryMessage } from './types';

/** The last messages of one channel's conversation with the AI, kept by its runtime. */
export interface ConversationMemory {
  messages: MemoryMessage[];
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const createUserMessage = (username: string, question: string): ChatMessage => ({
  role: 'user',
  content: `[user: ${username}] ${question}`,
});

export const cleanAiMention = (message: string, channel: ChannelContext): string => (
  message.replace(new RegExp(escapeRegExp(getAiMention(channel)), 'ig'), '').trim()
);

export const buildConversation = (
  memory: ConversationMemory,
  channel: ChannelContext,
  username: string,
  question: string,
  music: MusicCommandInfo[] = [],
): ChatMessage[] => {
  const history = memory.messages;

  return [
    { role: 'system', content: getSystemPrompt(channel, music) },
    ...history.map((item) => ({
      role: item.role,
      content: `[user: ${item.username}] ${item.content}`,
    })),
    createUserMessage(username, question),
  ];
};

export const saveConversationResult = (
  memory: ConversationMemory,
  channel: ChannelContext,
  username: string,
  question: string,
  result: AiResult,
): void => {
  const history = memory.messages;
  const assistantContent = result.command ? JSON.stringify(result.command) : result.answer || '';

  const updatedHistory: MemoryMessage[] = [
    ...history,
    { username, role: 'user', content: question },
    { username: channel.bot.twitchUsername, role: 'assistant', content: assistantContent },
  ];

  memory.messages = updatedHistory.slice(-getAiSettings(channel).aiMemoryMessages);
};
