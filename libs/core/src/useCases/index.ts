import type { Repositories } from '../domain/ports';
import { createAccountService, type AccountService } from './accounts';
import { createChannelService, type ChannelService } from './channels';
import { createChannelSettingsService, type ChannelSettingsService } from './channelSettings';
import { createCommandService, type CommandService } from './commands';
import { createEventService, type EventService } from './events';
import { createListService, type ListService } from './lists';
import { createTimerService, type TimerService } from './timers';
import { createVariableService, type VariableService } from './variables';

/**
 * The use cases of the bot: the chat built-ins, the CLI scripts, and the API call these
 * instead of the repositories, so every entry point applies the same rules.
 */
export interface Services {
  commands: CommandService;
  events: EventService;
  timers: TimerService;
  lists: ListService;
  variables: VariableService;
  channelSettings: ChannelSettingsService;
  channels: ChannelService;
  accounts: AccountService;
}

export const createServices = (repos: Repositories): Services => ({
  commands: createCommandService(repos),
  events: createEventService(repos),
  timers: createTimerService(repos),
  lists: createListService(repos),
  variables: createVariableService(repos),
  channelSettings: createChannelSettingsService(repos),
  channels: createChannelService(repos),
  accounts: createAccountService(repos),
});
