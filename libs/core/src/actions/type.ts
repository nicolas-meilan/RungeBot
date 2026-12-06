import { ChatPort, ChatUser } from '../domain/chat';
import { ChannelContext } from '../domain/channel';

export type BuiltinCommandHandler = (params: {
  chat: ChatPort;
  channel: ChannelContext;
  value?: string;
  user?: ChatUser;
}) => void | Promise<void>;
