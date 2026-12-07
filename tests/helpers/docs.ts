import { http, HttpResponse } from 'msw';
import type { SetupServer } from 'msw/node';
import { expect, vi } from 'vitest';
import type { ChannelContext } from '@runge-bot/core/domain/channel';
import type { ChatCommandDefinition } from '@runge-bot/core/services/chatCommandExecutor';
import type { UserRole } from '@runge-bot/core/actions/userRoles';
import { toTwitchEvent } from '@runge-bot/twitch/eventSubMapper';
import { DOC_USERS, type ApiAnswer, type CommandStep, type DocUser, type Reply, type SetupStep, type Turn } from '../../apps/web/src/docs/model';
import { execute, getBootedServices, OWNER_USER_ID } from './app';
import { chatUser, type FakeChat } from './chat';

/*
 * Runs the documentation's examples against the real engine: creates what a recipe or example sets
 * up (as the panel would), then replays its conversation and checks every answer it shows.
 */

/** The definition the panel's command editor saves for these fields (see toCommandBody). */
export const toCommandDefinition = (step: CommandStep): ChatCommandDefinition => ({
  response: step.response,
  ...(step.separator ? { argumentSeparator: step.separator } : {}),
  ...(step.optional?.length ? { optionalArguments: step.optional } : {}),
  ...(step.request ? {
    request: {
      method: step.request.method,
      url: step.request.url,
      headers: step.request.headers ?? {},
      ...(step.request.body ? { body: step.request.body } : {}),
      error: step.request.error ?? '',
    },
  } : {}),
} as ChatCommandDefinition);

export const docChatUser = (user: DocUser) => {
  const { username, displayName } = DOC_USERS[user];
  return chatUser({
    id: user === 'broadcaster' ? '1001' : `9${Object.keys(DOC_USERS).indexOf(user)}`,
    username,
    displayName,
    isBroadcaster: user === 'broadcaster',
    isMod: user === 'mod',
    isVip: user === 'vip',
    isSubscriber: user === 'subscriber',
  });
};

export const applySteps = async (steps: SetupStep[]) => {
  const services = getBootedServices();
  for (const step of steps) {
    switch (step.kind) {
    case 'command':
      await services.commands.addCommand(
        OWNER_USER_ID, step.aliases, toCommandDefinition(step), step.description ?? '', step.role as UserRole | undefined, step.subcommand ?? false,
      );
      break;
    case 'event':
      await services.events.addEvent(OWNER_USER_ID, step.reward ? 'powerup' : 'eventsub', step.key, step.action, '');
      break;
    case 'timer':
      await services.timers.addTimer(OWNER_USER_ID, step.name, step.minutes, step.action);
      break;
    case 'list':
      await services.lists.saveList(OWNER_USER_ID, step.name, step.expiration ? { expiration: step.expiration } : {});
      for (const item of step.items ?? []) await services.lists.addItem(OWNER_USER_ID, step.name, item);
      break;
    case 'variable':
      await services.variables.setVariable(OWNER_USER_ID, step.name, step.value);
      break;
    case 'defaults':
      await services.commands.setDefaultValues(OWNER_USER_ID, step.command, step.field, step.key, step.values);
      break;
    }
  }
};

/** Answers the APIs of an example and records which ones were called. */
export const mockApis = (network: SetupServer, answers: ApiAnswer[] = []) => {
  const called = new Set<string>();
  network.use(...answers.map((answer) => {
    const method = answer.method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete';
    return http[method](answer.url, () => {
      called.add(`${answer.method} ${answer.url}`);
      return answer.json === undefined
        ? new HttpResponse(null, { status: answer.status })
        : HttpResponse.json(answer.json as Record<string, unknown>, { status: answer.status });
    });
  }));
  return { expectAllCalled: () => expect([...called].sort()).toEqual(answers.map(({ method, url }) => `${method} ${url}`).sort()) };
};

const expectReplies = (messages: string[], replies: Reply[], what: string) => {
  expect(messages, what).toHaveLength(replies.length);
  replies.forEach((reply, index) => {
    if (typeof reply === 'string') expect(messages[index], what).toBe(reply);
    else expect(messages[index], what).toMatch(new RegExp(reply.pattern, 'u'));
  });
};

/** Replays the turns of a conversation in the channel, checking the bot's answers after each one. */
export const playTurns = async (turns: Turn[], { chat, channel }: { chat: FakeChat; channel: ChannelContext }) => {
  const dispatcher = await import('@runge-bot/core/commandDispatcher');
  const { default: executeTwitchEvent } = await import('@runge-bot/core/actions/eventActions');
  for (const turn of turns) {
    chat.clear();
    switch (turn.kind) {
    case 'chat': {
      const { command, value } = dispatcher.parseCommandMessage(turn.message);
      await dispatcher.executeCommand({ chat: chat.client, channel, user: docChatUser(turn.user), command, value });
      expectReplies(chat.messages(), turn.replies, `${turn.user}: ${turn.message}`);
      break;
    }
    case 'event':
      await executeTwitchEvent({ chat: chat.client, channel, event: toTwitchEvent(turn.type, turn.data) });
      expectReplies(chat.messages(), turn.replies, `event ${turn.type}`);
      break;
    case 'timer': {
      const { ChatTimerScheduler } = await import('@runge-bot/core/services/chatTimers');
      const timer = await channel.repos.chatTimers.getChatTimer(channel.id, turn.name);
      if (!timer) throw new Error(`No timer ${turn.name}`);
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
      const scheduler = new ChatTimerScheduler(chat.client, channel);
      try {
        await scheduler.start();
        await vi.advanceTimersByTimeAsync(timer.intervalMinutes * 60_000);
        await vi.waitFor(() => expect(chat.messages().length).toBeGreaterThanOrEqual(turn.replies.length));
      } finally {
        scheduler.stop();
        vi.useRealTimers();
      }
      expectReplies(chat.messages(), turn.replies, `timer ${turn.name}`);
      break;
    }
    case 'expire': {
      const { ChatListExpiration } = await import('@runge-bot/core/services/chatListExpiration');
      await execute('UPDATE chat_list_item SET created_at = created_at - ?', [400 * 24 * 60 * 60_000]);
      const expiration = new ChatListExpiration(chat.client, channel);
      try {
        expiration.start();
        await vi.waitFor(() => expect(chat.messages().length).toBeGreaterThanOrEqual(turn.replies.length));
      } finally {
        expiration.stop();
      }
      expectReplies(chat.messages(), turn.replies, `expire ${turn.list}`);
      break;
    }
    case 'wait':
      await vi.advanceTimersByTimeAsync(turn.seconds * 1000);
      expectReplies(chat.messages(), turn.replies, `wait ${turn.seconds}s`);
      break;
    }
  }
};
