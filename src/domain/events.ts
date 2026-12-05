import type { ChatEventSourceType } from '../configuration/chatEvents';

/** An action that runs on a Twitch event or a channel point reward. */
export type ChatEvent = {
  sourceType: ChatEventSourceType;
  eventKey: string;
  action: string;
  description: string;
};

/** A user-facing error about events: its message is sent to the chat. */
export class ChatEventError extends Error {}
