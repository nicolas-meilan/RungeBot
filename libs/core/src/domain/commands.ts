import type { UserRole } from '../actions/userRoles';
import type { ChatCommandDefinition } from '../services/chatCommandExecutor';

/** Default-value target that holds the whole response of a single-argument command. */
export const CHAT_COMMAND_DEFAULT_RESULT_FIELD = '$result';

/** Default-value target that holds the arguments used when a command runs without any. */
export const CHAT_COMMAND_DEFAULT_ARGUMENTS_FIELD = '$arguments';

/** Lookup value of the arguments used when a command runs without any. */
export const CHAT_COMMAND_VOID_ARGUMENTS_LOOKUP = 'void_arguments';

/** A stored command of a channel. Its `id` is shared by all of its aliases. */
export type ChatCommand = {
  id: number;
  /** The channel that owns it (its broadcaster's user ID). */
  channelId: number;
  aliases: string[];
  definition: ChatCommandDefinition;
  description: string;
  /** Who can run it, each role on its own (see AllowedRoles): BASIC alone is everyone, empty is only the broadcaster. */
  allowedRoles: UserRole[];
  isSubcommand: boolean;
  /** How many times it ran with {COUNTER} in it, or the number the person gave it. */
  counter: number;
};

/** A command ready to store: aliases normalized and the definition validated (CommandService does it). */
export type NewChatCommand = Omit<ChatCommand, 'id' | 'channelId' | 'counter'>;

export type ChatCommandDefaultValues = {
  result?: string;
  arguments?: Record<string, string | string[]>;
  body: Record<string, string | string[]>;
};

/** The stored default values of one target field ($result, $arguments, or a body field) and lookup key. */
export type ChatCommandDefaultValueEntry = {
  targetField: string;
  lookupValue: string;
  values: Record<string, string | string[]>;
};

export type RemoveChatCommandResult = {
  alias: string;
  valueDeleted: boolean;
};

/** A user-facing error about commands: its message is sent to the chat. */
export class ChatCommandError extends Error {}
