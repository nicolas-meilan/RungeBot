import type { ChatEventSourceType } from '../configuration/chatEvents';
import type { DiscordConfig } from './discord';

/** An action that runs on a Twitch event or a channel point reward. */
export type ChatEvent = {
  sourceType: ChatEventSourceType;
  eventKey: string;
  action: string;
  description: string;
  discord?: DiscordConfig;
};

/** A user-facing error about events: its message is sent to the chat. */
export class ChatEventError extends Error {}
