import type { UserRole } from '../actions/userRoles';
import type { ChatEventSourceType } from '../configuration/chatEvents';
import type { ChatCommandDefinition } from '../services/chatCommandExecutor';
import type { StoredChannelSettings } from './settings';

type DefaultValues = Record<string, string | string[]>;

export type ExportedCommandDefault = {
  targetField: string;
  lookupValues: string[];
  values: DefaultValues;
};

export type ExportedCommand = {
  aliases: string[];
  description: string;
  requiredRole?: UserRole;
  isSubcommand?: boolean;
  definition: ChatCommandDefinition;
  defaults?: ExportedCommandDefault[];
};

export type ExportedEvent = {
  sourceType: ChatEventSourceType;
  eventKey: string;
  action: string;
  description: string;
};

export type ExportedTimer = {
  name: string;
  intervalMinutes: number;
  action: string;
  description: string;
};

export type ExportedList = {
  name: string;
  isAvailable: boolean;
  expireAfterMinutes?: number;
  onExpire?: string;
  items: Record<string, unknown>[];
};

/**
 * Everything a broadcaster configured: users, permission roles, tokens, and VIPs are not included.
 * Settings hold only what the channel changed; a forced import restores the defaults of the rest.
 */
export type ExportedData = {
  settings?: StoredChannelSettings;
  commands: ExportedCommand[];
  events: ExportedEvent[];
  timers: ExportedTimer[];
  lists: ExportedList[];
};

export type ImportSummary = Record<keyof ExportedData, { added: number; skipped: number }> & {
  commands: { added: number; skipped: number; replaced?: number };
};
