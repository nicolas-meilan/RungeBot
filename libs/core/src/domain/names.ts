/**
 * Command aliases and list names share one rule: lowercase letters a-z, numbers, and underscores. No accents, ñ,
 * spaces, or other symbols, so they read the same in the chat, in templates, and in the database.
 */
export const CHAT_NAME_CHARACTERS = 'a-z0-9_';

/** One name in a larger pattern, such as !(name) in a template; callers add the i flag where case may vary. */
export const CHAT_NAME_SOURCE = `[${CHAT_NAME_CHARACTERS}]+`;

const CHAT_NAME = new RegExp(`^${CHAT_NAME_SOURCE}$`);

/** Whether a name, already lowercase, follows the rule. */
export const isChatName = (value: string): boolean => CHAT_NAME.test(value);
