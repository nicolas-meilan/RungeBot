import type { HttpClient } from '../domain/http';
import type { MusicUsageListener } from '../domain/music';
import type { Repositories } from '../domain/ports';
import { createAccountService, type AccountService } from './accounts';
import { createChannelService, type ChannelService } from './channels';
import { createChannelSettingsService, type ChannelSettingsService } from './channelSettings';
import { createCommandService, type CommandService } from './commands';
import { createEventService, type EventService } from './events';
import { createGiveawayService, type GiveawayService } from './giveaways';
import { createListService, type ListService } from './lists';
import { createMusicService, type MusicService } from './music';
import { createReactionService, type ReactionService } from './reactions';
import { createStreamSummaryService, type StreamSummaryService } from './streamSummary';
import { createTimerService, type TimerService } from './timers';
import { createVariableService, type VariableService } from './variables';
import { createOverlayService, type OverlayService } from './overlay';

/**
 * The use cases of the bot: the chat built-ins, the CLI scripts, and the API call these
 * instead of the repositories, so every entry point applies the same rules.
 */
export interface Services {
  commands: CommandService;
  events: EventService;
  timers: TimerService;
  reactions: ReactionService;
  lists: ListService;
  variables: VariableService;
  channelSettings: ChannelSettingsService;
  channels: ChannelService;
  accounts: AccountService;
  overlay: OverlayService;
  music: MusicService;
  giveaways: GiveawayService;
  streamSummary: StreamSummaryService;
}

/** The part of a channel a write changed, for whoever shows it live (the panel). */
export type ChannelChange = 'commands' | 'reactions' | 'events' | 'timers' | 'lists' | 'settings' | 'music' | 'giveaways';

/** Called after every successful write of the channel's content. It must not throw. */
export type ChannelChangeListener = (channelId: number, change: ChannelChange) => void;

export interface ServicesOptions {
  onChange?: ChannelChangeListener;
  /** Looks up songs on YouTube; without it no song can be added. */
  http?: HttpClient;
  /** Hears what is counted of the music for the anonymous statistics. It must not throw. */
  onMusicUsage?: MusicUsageListener;
}

type ChannelWrite<T> = {
  [K in keyof T]: T[K] extends (channelId: number, ...args: any[]) => Promise<unknown> ? K : never;
}[keyof T];

/** The service with its writes calling onChange after they succeed. */
const notifying = <T extends object>(
  service: T,
  change: ChannelChange,
  writes: Array<ChannelWrite<T>>,
  onChange: ChannelChangeListener | undefined,
): T => {
  if (!onChange) return service;
  const wrapped = { ...service } as Record<PropertyKey, unknown>;
  for (const name of writes) {
    const write = service[name] as (channelId: number, ...args: unknown[]) => Promise<unknown>;
    wrapped[name] = async (channelId: number, ...args: unknown[]) => {
      const result = await write(channelId, ...args);
      onChange(channelId, change);
      return result;
    };
  }
  return wrapped as T;
};

export const createServices = (repos: Repositories, { onChange, http, onMusicUsage }: ServicesOptions = {}): Services => ({
  commands: notifying(createCommandService(repos), 'commands', [
    'addCommand', 'updateCommand', 'updateDescription', 'setCounter', 'removeCommand', 'setDefaultValues', 'addDefaultValue', 'removeDefaultValues',
  ], onChange),
  reactions: notifying(createReactionService(repos), 'reactions', ['addReaction', 'updateReaction', 'removeReaction'], onChange),
  events: notifying(createEventService(repos), 'events', ['addEvent', 'removeEvent'], onChange),
  timers: notifying(createTimerService(repos), 'timers', ['addTimer', 'removeTimer'], onChange),
  lists: notifying(createListService(repos), 'lists', [
    'saveList', 'addItem', 'updateItem', 'removeItem', 'cleanList', 'removeList', 'setAvailability', 'removeExpiredItem',
  ], onChange),
  variables: createVariableService(repos),
  channelSettings: notifying(createChannelSettingsService(repos), 'settings', [
    'setAllowModAdminCommands', 'setSetting', 'updateSetting', 'resetSetting',
  ], onChange),
  channels: createChannelService(repos),
  accounts: createAccountService(repos),
  overlay: createOverlayService({ overlay: repos.overlay, chatCommands: repos.chatCommands }),
  music: notifying(createMusicService(repos, http, undefined, onMusicUsage), 'music', [
    'saveSettings', 'saveCommand', 'saveShortcut', 'setProviderKey', 'request', 'remove', 'promote', 'skip', 'finish',
    'clearQueue', 'previous', 'playFromPlaylist', 'addToPlaylist', 'importPlaylist', 'saveCurrent', 'removeFromPlaylist', 'clearPlaylist',
  ], onChange),
  streamSummary: createStreamSummaryService(repos),
  giveaways: notifying(createGiveawayService(repos), 'giveaways', [
    'open', 'again', 'join', 'removePerson', 'setOpen', 'fight', 'cry', 'decide', 'finish', 'cancel',
  ], onChange),
});
