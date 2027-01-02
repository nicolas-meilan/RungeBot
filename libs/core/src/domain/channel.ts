import type { HttpClient } from './http';
import type { Repositories } from './ports';
import type { Services } from '../useCases';
import type { ChatUser } from './chat';
import type { OverlayTriggerRef } from './overlay';
import type { ChannelDiscord } from './discord';

/** A Twitch account as the core sees it: the broadcaster of a channel or the bot that chats in it. */
export interface TwitchAccount {
  twitchId: string;
  /** Twitch login, lowercase. */
  twitchUsername: string;
}

/** Live state of a channel's stream, updated by the stream check at startup and by stream.online/offline events. */
export interface StreamState {
  isOnline: boolean;
  /** When the live stream started (ms), as Twitch says. */
  startedAt?: number;
}

/**
 * Access tokens of the channel's accounts, refreshed when needed. Never opens a login: without
 * usable tokens it resolves undefined.
 */
export interface AccessTokens {
  get: (account: TwitchAccount) => Promise<string | undefined>;
}

/** Reschedules the stored timers of a channel after they change. The channel runtime provides it. */
export interface ChannelTimers {
  reload: () => Promise<void>;
}

/** Someone connected to the channel's chat, whether they write or not. */
export interface Chatter {
  /** Login, lowercase. */
  username: string;
  displayName: string;
}

/** Who is connected to the channel's chat, without its bot or the well-known ones. Never rejects: empty when it cannot be read. */
export interface ChannelChatters {
  get: () => Promise<Chatter[]>;
}

export interface DelayedResponse {
  delaySeconds: number;
  text: string;
}

/** What ran after a command or an event action: the overlay of the channel receives it. */
export interface CommandExecutedEvent {
  command: string | null;
  /** The overlay triggers this run matches: the overlay shows the ones the channel enabled. */
  overlayTriggers: OverlayTriggerRef[];
  source: 'chat' | 'event' | 'command';
  data: unknown;
  /** The non-secret chat user context available to command templates. */
  user?: Partial<ChatUser>;
  /** Text typed after a command, if this event came from chat. */
  commandValue?: string;
  response: string;
  silentResponse?: string;
  delayedResponses?: DelayedResponse[];
  endpointResponse?: unknown;
  endpointError?: unknown;
  event?: {
    key: string;
    sourceType: 'eventsub' | 'powerup';
    twitchSource: string;
    action: string;
    username: string;
    message: string;
    messageId?: string;
  };
}

/** Sends events to the overlays connected to a channel. Never rejects. */
export interface ChannelOverlay {
  commandExecuted: (event: CommandExecutedEvent) => Promise<void>;
}

/** Gives each channel its overlay, by channel ID. */
export interface ChannelOverlays {
  forChannel: (channelId: number) => ChannelOverlay;
}

/**
 * One channel the bot serves: who owns it, which bot chats in it, whether it is live, and the
 * repositories that read and write its data. The core receives it explicitly instead of reading
 * process-wide state. Everything stored per channel is keyed by `id`
 * (channel.repos.channelSettings.getChannelSettings(channel.id)).
 */
export interface ChannelContext {
  /**
   * The channel's ID in the database: its broadcaster's user ID, not tied to Twitch. Use it to key
   * anything per channel that is not a Twitch API call.
   */
  id: number;
  /** Channel login, lowercase and without the leading '#': the channel passed to ChatPort.say. */
  name: string;
  broadcaster: TwitchAccount;
  bot: TwitchAccount;
  /** Client ID of the Twitch app the bot runs as, for the TWITCH_APP_CLIENT_ID request variable. */
  twitchClientId: string;
  stream: StreamState;
  /** The storage ports (domain/ports.ts), shared by every channel of the process. Reads only: changes go through `services`. */
  repos: Repositories;
  /** The use cases (useCases/) over `repos`: every change to the channel data goes through them. */
  services: Services;
  /** Access tokens of `broadcaster` and `bot`, for request variables. */
  accessTokens: AccessTokens;
  /** Who is in the chat, for {CHATTERS}. */
  chatters: ChannelChatters;
  /** Sends the requests of commands (url=(...)). */
  http: HttpClient;
  /** Set by the channel runtime when it starts; before that, stored timers wait for it. */
  timers: ChannelTimers;
  /** The overlays of the channel; without an overlay server, events go nowhere. */
  overlay: ChannelOverlay;
  /** The Discord channels of this one; posting does nothing without any. */
  discord: ChannelDiscord;
  /** When each command with a cooldown last ran from this channel's chat, by command ID (in memory). */
  commandCooldowns: Map<number, number>;
  /** When each person last used a music command, by their Twitch ID (in memory). */
  musicCooldowns: Map<string, number>;
}
