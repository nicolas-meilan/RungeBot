import {
  getAiConfig,
  getAiMention,
  getSystemPrompt,
} from './aiConfig';
import { getBotUsername } from '../twitch/accounts';
import { AiResult, ChatMessage, MemoryMessage } from './types';

const memoryByChannel = new Map<string, MemoryMessage[]>();

const createUserMessage = (username: string, question: string): ChatMessage => ({
  role: 'user',
  content: `[user: ${username}] ${question}`,
});

export const normalizeChannel = (channel: string): string => channel.toLowerCase();

export const cleanAiMention = (message: string): string => (
  message.replace(new RegExp(getAiMention(), 'ig'), '').trim()
);

export const buildConversation = (channel: string, username: string, question: string): ChatMessage[] => {
  const history = memoryByChannel.get(normalizeChannel(channel)) || [];

  return [
    { role: 'system', content: getSystemPrompt() },
    ...history.map((item) => ({
      role: item.role,
      content: `[user: ${item.username}] ${item.content}`,
    })),
    createUserMessage(username, question),
  ];
};

export const saveConversationResult = (
  channel: string,
  username: string,
  question: string,
  result: AiResult,
): void => {
  const channelKey = normalizeChannel(channel);
  const history = memoryByChannel.get(channelKey) || [];
  const assistantContent = result.answer || JSON.stringify(result.command);

  const updatedHistory: MemoryMessage[] = [
    ...history,
    { username, role: 'user', content: question },
    { username: getBotUsername(), role: 'assistant', content: assistantContent },
  ];

  memoryByChannel.set(channelKey, updatedHistory.slice(-getAiConfig().memoryMessages));
};
