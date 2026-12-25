/** A chat user as the core sees it, whatever chat transport delivered the message. */
export interface ChatUser {
  /** Twitch user ID; empty when unknown, as in event and timer actions. */
  id: string;
  /** Twitch login, lowercase. */
  username: string;
  displayName: string;
  isBroadcaster: boolean;
  isMod: boolean;
  isVip: boolean;
  /** Has an active subscription, founders included. */
  isSubscriber: boolean;
  /** The color of their name in the chat, #rrggbb, when they chose one. */
  color?: string;
}

/** Sends messages to a chat channel. The core talks to the chat only through this port. */
export interface ChatPort {
  /** Never rejects: the adapter handles and logs its own errors. */
  say(channel: string, message: string): Promise<void>;
}

export interface ChatMessage {
  /** Channel login, lowercase and without the leading '#'. */
  channel: string;
  text: string;
  user: ChatUser;
  /** True when this bot connection sent the message. */
  self: boolean;
}
