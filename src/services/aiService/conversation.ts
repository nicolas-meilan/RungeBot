import {
  getAiConfig,
  getAiMention,
  getSystemPrompt,
} from './aiConfig';
import { ChannelContext } from '../../domain/channel';
import { AiResult, ChatMessage, MemoryMessage } from './types';

const memoryByChannel = new Map<string, MemoryMessage[]>();

const createUserMessage = (username: string, question: string): ChatMessage => ({
  role: 'user',
  content: `[user: ${username}] ${question}`,
});

export const cleanAiMention = (message: string, channel: ChannelContext): string => (
  message.replace(new RegExp(getAiMention(channel), 'ig'), '').trim()
);

export const buildConversation = (channel: ChannelContext, username: string, question: string): ChatMessage[] => {
  const history = memoryByChannel.get(channel.name) || [];

  return [
    { role: 'system', content: getSystemPrompt(channel) },
    ...history.map((item) => ({
      role: item.role,
      content: `[user: ${item.username}] ${item.content}`,
    })),
    createUserMessage(username, question),
  ];
};

export const saveConversationResult = (
  channel: ChannelContext,
  username: string,
  question: string,
  result: AiResult,
): void => {
  const channelKey = channel.name;
  const history = memoryByChannel.get(channelKey) || [];
  const assistantContent = result.answer || JSON.stringify(result.command);

  const updatedHistory: MemoryMessage[] = [
    ...history,
    { username, role: 'user', content: question },
    { username: channel.bot.twitchUsername, role: 'assistant', content: assistantContent },
  ];

  memoryByChannel.set(channelKey, updatedHistory.slice(-getAiConfig().memoryMessages));
};
