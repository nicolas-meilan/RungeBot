import { ChatPort, ChatUser } from '../domain/chat';

export type BuiltinCommandHandler = (params: {
  chat: ChatPort
  value?: string;
  user?: ChatUser;
}) => void | Promise<void>;
