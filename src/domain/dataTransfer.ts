import type { UserRole } from '../actions/userRoles';
import type { ChatEventSourceType } from '../configuration/chatEvents';
import type { ChatCommandDefinition } from '../services/chatCommandExecutor';
import type { ChannelSettings } from './settings';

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
 * Settings are optional in a file; a forced import without them restores the defaults.
 */
export type ExportedData = {
  settings?: ChannelSettings;
  commands: ExportedCommand[];
  events: ExportedEvent[];
  timers: ExportedTimer[];
  lists: ExportedList[];
};

export type ImportSummary = Record<keyof ExportedData, { added: number; skipped: number }>;
