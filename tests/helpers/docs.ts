import { createHash } from 'node:crypto';
import { http, HttpResponse } from 'msw';
import type { SetupServer } from 'msw/node';
import { expect, vi } from 'vitest';
import type { ChannelContext, CommandExecutedEvent } from '@runge-bot/core/domain/channel';
import type { OverlayMediaType, OverlayTriggerRef } from '@runge-bot/core/domain/overlay';
import type { ChatCommandDefinition } from '@runge-bot/core/services/chatCommandExecutor';
import { getScopesForRoles } from '@runge-bot/twitch/auth';
import { toTwitchEvent } from '@runge-bot/twitch/eventSubMapper';
import { DOC_USERS, type ApiAnswer, type CommandStep, type DocUser, type OverlayStep, type Reply, type SetupStep, type Turn } from '../../apps/web/src/docs/model';
import { mediaTypeOf, toOverlayElement } from '../../apps/web/src/docs/overlaySteps';
import { execute, getBootedRepos, getBootedServices, OWNER_USER_ID } from './app';
import { chatUser, type FakeChat } from './chat';
import { TWITCH_SCOPES } from './twitchScopes';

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
  ...(step.discord ? { discord: step.discord } : {}),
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

/** The trigger of an overlay step, as the panel's list picks it. */
const overlayTriggerOf = (step: OverlayStep): OverlayTriggerRef => {
  if ('event' in step.trigger) return { sourceType: 'eventsub', eventKey: step.trigger.event };
  if ('reward' in step.trigger) return { sourceType: 'powerup', eventKey: step.trigger.reward };
  const alias = step.trigger.command;
  const command = getBootedRepos().chatCommands.getChatCommand(OWNER_USER_ID, alias);
  if (!command) throw new Error(`No command !${alias} for the overlay step`);
  return { sourceType: 'command', commandId: command.id };
};

/** Saves an overlay step with the overlay service, putting each file it names in the library (a row: no file is read). */
const applyOverlayStep = async (step: OverlayStep) => {
  const repos = getBootedRepos();
  const files = new Map((await repos.overlay.listAssets(OWNER_USER_ID)).map((asset) => [asset.originalName, asset.id]));
  for (const { file } of step.elements) {
    if (!file || files.has(file)) continue;
    const asset = await repos.overlay.addAsset(OWNER_USER_ID, {
      originalName: file, mediaType: mediaTypeOf(file) as OverlayMediaType, sizeBytes: 1024,
      sha256: createHash('sha256').update(file).digest('hex'), storageKey: crypto.randomUUID(),
    });
    files.set(file, asset.id);
  }
  const elements = step.elements.map((element) => toOverlayElement(element, (file) => files.get(file)!));
  await getBootedServices().overlay.saveTrigger(OWNER_USER_ID, overlayTriggerOf(step), true, elements, step.cooldown ?? 0);
};

export const applySteps = async (steps: SetupStep[]) => {
  const services = getBootedServices();
  for (const step of steps) {
    switch (step.kind) {
    case 'command':
      await services.commands.addCommand(
        OWNER_USER_ID, step.aliases, toCommandDefinition(step), step.description ?? '', step.roles, step.subcommand ?? false,
      );
      break;
    case 'reaction':
      await services.reactions.addReaction(OWNER_USER_ID, { phrases: step.phrases, action: step.action, cooldownSeconds: step.cooldown });
      break;
    case 'event':
      await services.events.addEvent(OWNER_USER_ID, step.reward ? 'powerup' : 'eventsub', step.key, step.action, '', step.discord, step.cooldown);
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
    case 'overlay':
      await applyOverlayStep(step);
      break;
    case 'ai':
      await services.channelSettings.setSetting(OWNER_USER_ID, 'aiUrl', step.url);
      await services.channelSettings.setSetting(OWNER_USER_ID, 'aiModel', step.model);
      await services.channelSettings.setSetting(OWNER_USER_ID, 'aiTrigger', step.trigger);
      await services.channelSettings.setSetting(OWNER_USER_ID, 'aiChatLanguage', step.language);
      await getBootedRepos().userVariables.setUserVariable(OWNER_USER_ID, 'AI_API_KEY', 'test-only-key');
      break;
    }
  }
};

const TWITCH_API = 'https://api.twitch.tv/helix/';

/** Whether Twitch would take the request: a Bearer token with the scope of the endpoint, and the app's Client-Id. */
const isAuthorizedByTwitch = (method: string, url: string, headers: Headers): boolean => {
  const endpoint = `${method} ${url.slice(TWITCH_API.length)}`;
  if (!(endpoint in TWITCH_SCOPES)) throw new Error(`${endpoint} needs its scope in TWITCH_SCOPES.`);
  const role = ({ 'Bearer bot-token': 'bot', 'Bearer user-token': 'broadcaster' } as const)[headers.get('Authorization') ?? ''];
  const scope = TWITCH_SCOPES[endpoint];
  return role !== undefined && headers.get('Client-Id') === 'test-client-id' && (!scope || getScopesForRoles([role]).includes(scope));
};

/** Answers the APIs of an example (Twitch with a 401 when the request is not authorized) and records which ones were called. */
export const mockApis = (network: SetupServer, answers: ApiAnswer[] = []) => {
  const called = new Set<string>();
  network.use(...answers.map((answer) => {
    const method = answer.method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete';
    return http[method](answer.url, ({ request }) => {
      called.add(`${answer.method} ${answer.url}`);
      if (answer.url.startsWith(TWITCH_API) && !isAuthorizedByTwitch(answer.method, answer.url, request.headers)) {
        return HttpResponse.json({ status: 401 }, { status: 401 });
      }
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

/** A turn that says what the overlay shows must fire an enabled trigger of the channel. */
const expectOverlay = async (channel: ChannelContext, runs: CommandExecutedEvent[], turn: Turn, what: string) => {
  if (!('overlay' in turn) || turn.overlay === undefined) return;
  const refs = runs.flatMap((run) => run.overlayTriggers);
  const fired = await channel.repos.overlay.findEnabledTriggers(channel.id, refs);
  expect(fired.length, `${what} shows something on the overlay`).toBeGreaterThan(0);
};

/** Replays the turns of a conversation in the channel, checking the bot's answers (and the overlay) after each one. */
export const playTurns = async (turns: Turn[], { chat, channel: target }: { chat: FakeChat; channel: ChannelContext }) => {
  const dispatcher = await import('@runge-bot/core/commandDispatcher');
  const usesAi = (await getBootedServices().channelSettings.getSettings(OWNER_USER_ID)).aiUrl !== '';
  const aiService = usesAi ? await import('@runge-bot/core/services/aiService/aiService') : undefined;
  const aiSession = aiService?.createAiSession({ timeoutMs: 1000, logTokenUsage: false });
  const { default: executeTwitchEvent } = await import('@runge-bot/core/actions/eventActions');
  const { ChatReactions } = await import('@runge-bot/core/services/chatReactions');
  const runs: CommandExecutedEvent[] = [];
  const channel: ChannelContext = {
    ...target,
    overlay: { commandExecuted: async (event) => { runs.push(event); await target.overlay.commandExecuted(event); } },
  };
  const reactions = new ChatReactions(chat.client, channel);
  const posted = vi.mocked(channel.discord.post);
  for (const turn of turns) {
    posted.mockClear();
    chat.clear();
    runs.length = 0;
    switch (turn.kind) {
    case 'chat': {
      // As ChannelRuntime sends them: a command, a mention of the AI, or a phrase with a reaction.
      if (turn.message.startsWith('!')) {
        const { command, value } = dispatcher.parseCommandMessage(turn.message);
        await dispatcher.executeCommand({ chat: chat.client, channel, user: docChatUser(turn.user), command, value });
      } else if (aiService && aiSession && aiService.isAiMention(turn.message, channel)) {
        await aiService.handleAiMention(aiSession, chat.client, channel, docChatUser(turn.user), turn.message);
      } else {
        await reactions.handle(docChatUser(turn.user), turn.message);
      }
      expectReplies(chat.messages(), turn.replies, `${turn.user}: ${turn.message}`);
      await expectOverlay(channel, runs, turn, `${turn.user}: ${turn.message}`);
      break;
    }
    case 'event':
      await executeTwitchEvent({ chat: chat.client, channel, event: toTwitchEvent(turn.type, turn.data) });
      expectReplies(chat.messages(), turn.replies, `event ${turn.type}`);
      await expectOverlay(channel, runs, turn, `event ${turn.type}`);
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
    expectReplies(posted.mock.calls.map(([post]) => post.text), ('discord' in turn ? turn.discord : undefined) ?? [], `${turn.kind} in Discord`);
  }
};
