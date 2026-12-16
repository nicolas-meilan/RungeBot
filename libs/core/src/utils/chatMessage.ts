export const COMMANDS_SEPARATOR = ' 💻 ';

const TWITCH_CHAT_MESSAGE_MAX_LENGTH = 400;

export const sanitizeChatMessageText = (message: string): string => message
  .split('')
  .filter((character) => {
    const code = character.charCodeAt(0);
    return code > 0x1f && (code < 0x7f || code > 0x9f);
  })
  .join('');

/** The text in at most maxLength characters, cut after a whole word and ending in … when it was longer. */
export const truncateChatText = (text: string, maxLength: number): string => {
  const characters = [...text];
  if (characters.length <= maxLength) return text;
  const cut = characters.slice(0, maxLength - 1).join('');
  const wholeWords = characters[maxLength - 1] === ' ' ? cut : cut.replace(/\s+\S*$/, '');
  return `${wholeWords.replace(/[\s,;:]+$/, '')}…`;
};

export const splitChatMessage = (message: string): string[] => {
  const commandParts = message.split(COMMANDS_SEPARATOR);
  if (commandParts.length === 1) return [message];

  const messages: string[] = [];
  let currentMessage = commandParts[0] || '';

  for (const commandPart of commandParts.slice(1)) {
    const nextMessage = currentMessage
      ? `${currentMessage}${COMMANDS_SEPARATOR}${commandPart}`
      : `${COMMANDS_SEPARATOR.trimStart()}${commandPart}`;

    if ([...nextMessage].length <= TWITCH_CHAT_MESSAGE_MAX_LENGTH) {
      currentMessage = nextMessage;
      continue;
    }

    if (currentMessage) messages.push(currentMessage);
    currentMessage = `${COMMANDS_SEPARATOR.trimStart()}${commandPart}`;
  }

  if (currentMessage) messages.push(currentMessage);
  return messages;
};

export const formatKnownCommandsForChat = (text: string, commands: Iterable<string>): string => {
  const commandNames = [...commands]
    .sort((firstCommand, secondCommand) => secondCommand.length - firstCommand.length)
    .map((command) => command.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|');

  if (!commandNames) return text;

  return text.replace(new RegExp(`(?<!\\()(${commandNames})(?![\\w-])`, 'gi'), '($1)');
};
