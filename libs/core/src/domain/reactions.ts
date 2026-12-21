/** What the bot does when someone writes one of these phrases in the chat, without the ! of the commands. */
export type NewChatReaction = {
  /** Lowercase, one space between words. A message matches when it starts with one of them. */
  phrases: string[];
  action: string;
  description: string;
  /** Seconds after a run during which the reaction does nothing, whoever writes. */
  cooldownSeconds: number;
};

export type ChatReaction = NewChatReaction & { id: number };

/** A user-facing error about reactions. */
export class ChatReactionError extends Error {}
