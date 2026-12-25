import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_LIST_EXPIRATION_MINUTES } from '@runge-bot/core/useCases/lists';
import { MAX_CHAT_TIMER_MINUTES } from '@runge-bot/core/useCases/timers';
import { MAX_CHAT_ACTION_LENGTH } from '@runge-bot/core/useCases/events';
import { MAX_OVERLAY_SECONDS } from '@runge-bot/core/useCases/overlay';
import { MAX_COMMAND_COOLDOWN_SECONDS } from '@runge-bot/core/services/commandCooldowns';
import { COMMAND_ROLE_ORDER } from '@runge-bot/core/actions/userRoles';
import { MUSIC_COMMAND, MUSIC_COMMAND_NAMES, MUSIC_SHORTCUT_NAMES } from '@runge-bot/core/configuration/musicCommands';
import { aiGuide, AI_GUIDE_EXAMPLE } from '../../../apps/web/src/docs/aiGuide';
import { EVENTS, FUNCTIONS, OVERLAY_VARIABLES, REQUEST_VARIABLES, VARIABLES } from '../../../apps/web/src/docs/reference';
import { MAX_REACTION_COOLDOWN_SECONDS, MIN_REACTION_COOLDOWN_SECONDS } from '@runge-bot/core/useCases/reactions';
import { bootApp, createTestChannel, getBootedRepos, getBootedServices, OWNER_USER_ID } from '../../helpers/app';
import { chatUser, createFakeChat } from '../../helpers/chat';

// The guide external AI agents read (docs/ai.md): complete, true, and short.

beforeEach(async () => {
  await bootApp();
});

describe('AI guide', () => {
  it('stays small: agents pay for every token', () => {
    // About 4 characters per token.
    expect(Math.ceil(aiGuide().length / 4)).toBeLessThanOrEqual(4700);
  });

  it('names every variable, function, and event', () => {
    const guide = aiGuide();
    for (const { insert } of [...VARIABLES, ...REQUEST_VARIABLES, ...FUNCTIONS]) expect(guide).toContain(insert);
    for (const { name } of OVERLAY_VARIABLES) expect(guide).toContain(name);
    for (const { key } of EVENTS) expect(guide).toContain(`- ${key}:`);
  });

  it('names the limits and roles of the core', () => {
    const guide = aiGuide();
    expect(guide).toContain(`every 1-${MAX_CHAT_TIMER_MINUTES} minutes`);
    expect(guide).toContain(`(up to ${MAX_LIST_EXPIRATION_MINUTES})`);
    expect(guide).toContain(`\`cooldownSeconds\` 1-${MAX_COMMAND_COOLDOWN_SECONDS}`);
    expect(guide).toContain(`\`cooldownSeconds\` (${MIN_REACTION_COOLDOWN_SECONDS}-${MAX_REACTION_COOLDOWN_SECONDS})`);
    expect(guide).toContain(`\`durationSeconds\` 1-${MAX_OVERLAY_SECONDS}`);
    expect(guide).toContain(`up to ${MAX_CHAT_ACTION_LENGTH} characters`);
    expect(guide).toContain(COMMAND_ROLE_ORDER.join(', '));
    expect(guide).toContain([MUSIC_COMMAND.slice(1), ...MUSIC_SHORTCUT_NAMES].join(', '));
    expect(guide).toContain(`\`!songs\` with ${MUSIC_COMMAND_NAMES.join(', ')}`);
  });

  it('knows what the panel does by itself, and the pages it gives for alerts', () => {
    const guide = aiGuide();
    for (const page of ['Giveaways', 'Music', 'Commands', 'Alerts', 'Artificial Intelligence', 'Variables', 'Settings']) expect(guide).toContain(`**${page}`);
    for (const path of ['alert', 'clipviewer']) expect(guide).toContain(`https://rungebot.app/${path}/?`);
    // The music it describes, as a file.
    const music = JSON.parse(/`(\{"settings".+?\})`/.exec(guide)![1]!.replace('<video ID>', 'aaaaaaaaaaa')) as object;
    expect(getBootedServices().channels.parseExportedData({ music }).music?.playlist).toHaveLength(1);
  });

  it('shows a file that imports and works', async () => {
    const json = /```json\n([\s\S]+?)\n```/.exec(aiGuide())![1]!;
    const { channels } = getBootedServices();
    const data = channels.parseExportedData(JSON.parse(json));
    expect(data.commands).toHaveLength(AI_GUIDE_EXAMPLE.commands.length);
    const { importUserData } = getBootedRepos().dataTransfer;
    await importUserData(OWNER_USER_ID, data, false);
    await getBootedRepos().chatCommands.refreshChatCommandCache();

    const chat = createFakeChat();
    const channel = createTestChannel();
    const { executeCommand, parseCommandMessage } = await import('@runge-bot/core/commandDispatcher');
    const leo = chatUser({ id: '7', username: 'leo', displayName: 'Leo' });
    for (const message of ['!join', '!join', '!roll']) await executeCommand({ chat: chat.client, channel, user: leo, ...parseCommandMessage(message) });
    expect(chat.messages().slice(0, 2)).toEqual(['You are in!', 'You are already in, or it is closed']);
    expect(chat.messages()[2]).toMatch(/^Leo rolled [1-6]$/);
    const { ChatReactions } = await import('@runge-bot/core/services/chatReactions');
    chat.clear();
    getBootedRepos().chatReactions.refreshChatReactionCache();
    await new ChatReactions(chat.client, channel).handle(leo, 'Hello everyone');
    expect(chat.messages()).toEqual(['Hi, Leo!']);
    expect(await getBootedRepos().overlay.listTriggers(OWNER_USER_ID)).toHaveLength(1);
  });
});
