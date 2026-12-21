/** What starts every command: in the chat, templates ({command=(!alias)}), exports, the AI, and the overlay events. */
export const COMMAND_PREFIX = '!';

/** An alias without its !, if it was typed with it: !game and game are both game. */
export const stripCommandPrefix = (alias: string): string => (
  alias.startsWith(COMMAND_PREFIX) ? alias.slice(COMMAND_PREFIX.length) : alias
);
