import { describe, expect, it } from 'vitest';
import {
  COMMANDS_SEPARATOR,
  formatKnownCommandsForChat,
  sanitizeChatMessageText,
  splitChatMessage,
} from '@twitch-bot/core/utils/chatMessage';

const length = (value: string): number => [...value].length;

describe('sanitizeChatMessageText', () => {
  it('removes C0 and C1 control characters but keeps printable text and emojis', () => {
    expect(sanitizeChatMessageText('hola\u0000\u0007 mundo\u001f\u007f\u0085\u009f 💻 ñ'))
      .toBe('hola mundo 💻 ñ');
  });

  it('removes line breaks and tabs so a message cannot inject chat lines', () => {
    expect(sanitizeChatMessageText('line one\r\nline two\tend')).toBe('line oneline twoend');
  });

  it('keeps the delete-adjacent printable ranges (space and tilde, non-breaking space)', () => {
    expect(sanitizeChatMessageText(' ~ ')).toBe(' ~ ');
  });
});

describe('splitChatMessage', () => {
  it('returns the message untouched when it has no command separator', () => {
    const message = 'x'.repeat(1_000);
    expect(splitChatMessage(message)).toEqual([message]);
  });

  it('keeps every command in a single message while it fits in 400 characters', () => {
    const message = ['Commands: !a', '!b', '!c'].join(COMMANDS_SEPARATOR);
    expect(splitChatMessage(message)).toEqual([message]);
  });

  it('starts a new message, prefixed with the separator, when the next command does not fit', () => {
    const first = 'a'.repeat(390);
    const second = 'b'.repeat(20);
    const third = 'c'.repeat(5);
    const parts = splitChatMessage([first, second, third].join(COMMANDS_SEPARATOR));

    expect(parts).toEqual([
      first,
      `💻 ${second}${COMMANDS_SEPARATOR}${third}`,
    ]);
    parts.forEach((part) => expect(length(part)).toBeLessThanOrEqual(400));
  });

  it('measures length in code points, so emojis count as one character', () => {
    const almostFull = '💻'.repeat(396);
    const parts = splitChatMessage([almostFull, 'ab'].join(COMMANDS_SEPARATOR));
    expect(parts).toHaveLength(2);
    expect(parts[1]).toBe('💻 ab');
    expect(splitChatMessage(['💻'.repeat(395), 'ab'].join(COMMANDS_SEPARATOR))).toHaveLength(1);
  });

  it('accepts a message of exactly 400 code points', () => {
    const first = 'a'.repeat(400 - length(COMMANDS_SEPARATOR) - 1);
    expect(splitChatMessage(`${first}${COMMANDS_SEPARATOR}b`)).toHaveLength(1);
  });

  it('skips an empty leading section', () => {
    expect(splitChatMessage(`${COMMANDS_SEPARATOR}!a`)).toEqual(['💻 !a']);
  });
});

describe('formatKnownCommandsForChat', () => {
  it('wraps every known command in parentheses, case-insensitively', () => {
    expect(formatKnownCommandsForChat('usá !help o !COMMANDS', ['!help', '!commands']))
      .toBe('usá (!help) o (!COMMANDS)');
  });

  it('prefers the longest command when one command is a prefix of another', () => {
    expect(formatKnownCommandsForChat('probá !addcommanddescription', ['!addcommand', '!addcommanddescription']))
      .toBe('probá (!addcommanddescription)');
  });

  it('does not wrap partial words or commands that are already wrapped', () => {
    expect(formatKnownCommandsForChat('(!help) !helpme !help-me !help.', ['!help']))
      .toBe('(!help) !helpme !help-me (!help).');
  });

  it('escapes regular expression characters in command names', () => {
    expect(formatKnownCommandsForChat('run !a+b now, not !aab', ['!a+b'])).toBe('run (!a+b) now, not !aab');
  });

  it('returns the text as is when there are no commands', () => {
    expect(formatKnownCommandsForChat('nothing to do', [])).toBe('nothing to do');
  });
});
