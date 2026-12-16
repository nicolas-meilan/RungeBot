import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootApp, createTestChannel, execute, query, OWNER_USER_ID, getBootedServices } from '../../helpers/app';
import type { ChannelContext } from '@runge-bot/core/domain/channel';
import { createFakeChat, FakeChat, CHAT_USERS } from '../../helpers/chat';
import { useMockNetwork } from '../../helpers/network';
import logger from '@runge-bot/core/utils/logger';

const system = vi.hoisted(() => ({ delay: vi.fn<(ms: number) => Promise<undefined>>(async () => undefined) }));
vi.mock('@runge-bot/core/utils/system', () => system);

const network = useMockNetwork();

let ChatListExpiration: typeof import('@runge-bot/core/services/chatListExpiration').ChatListExpiration;
let expiration: InstanceType<typeof ChatListExpiration>;
let dispatcher: typeof import('@runge-bot/core/commandDispatcher');
let chat: FakeChat;
let channel: ChannelContext;

const DAY = 24 * 60 * 60 * 1000;

beforeEach(async () => {
  await bootApp();
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  ({ ChatListExpiration } = await import('@runge-bot/core/services/chatListExpiration'));
  dispatcher = await import('@runge-bot/core/commandDispatcher');
  chat = createFakeChat();
  channel = createTestChannel();
  expiration = new ChatListExpiration(chat.client, channel);
  system.delay.mockClear();
  vi.mocked(logger.info).mockClear();
  vi.mocked(logger.warn).mockClear();
  vi.mocked(logger.error).mockClear();
  await getBootedServices().commands.addCommand(OWNER_USER_ID, ['si'], { response: 'TRUE' }, '');
  await getBootedServices().commands.addCommand(OWNER_USER_ID, ['no'], { response: ' false ' }, '');
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

const admin = async (message: string) => {
  const { command, value } = dispatcher.parseCommandMessage(message);
  await dispatcher.executeCommand({ chat: chat.client, channel, user: CHAT_USERS.broadcaster, command, value });
  chat.clear();
};

const createList = async (action: string | undefined, keys: string[]) => {
  await admin(`!addlist cola / 1d${action ? ` / ${action}` : ''}`);
  for (const key of keys) await admin(`!addlistitem cola / {"key":"${key}","value":"V-${key}"}`);
};

const ageItems = (keys: string[], milliseconds: number) => execute(
  `UPDATE chat_list_item SET created_at = created_at - ? WHERE json_extract(data_json, '$.key') IN (${keys.map(() => '?').join(',')})`,
  [milliseconds, ...keys],
);

const remainingKeys = async () => (
  await query<{ key: string }>("SELECT json_extract(data_json, '$.key') AS key FROM chat_list_item ORDER BY position")
).map(({ key }) => key);

const waitForCheck = () => vi.waitFor(() => expect(logger.info).toHaveBeenCalledWith(expect.stringMatching(/^Expired list items to process: /)));

describe('list expiration', () => {
  it('runs list actions after successful adds and removals with the affected item', async () => {
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'cola', {
      onAddAction: 'Agregado {ITEM.key} a {LIST_NAME}',
      onRemoveAction: 'Quitado {ITEM.value} de {LIST_NAME}',
    });
    const { command: addCommand, value: addValue } = dispatcher.parseCommandMessage('!addlistitem cola / {"key":"a","value":"Ana"}');
    await dispatcher.executeCommand({ chat: chat.client, channel, user: CHAT_USERS.broadcaster, command: addCommand, value: addValue });
    await vi.waitFor(() => expect(chat.messages()).toContain('Agregado a a cola'));
    chat.clear();
    const { command: removeCommand, value: removeValue } = dispatcher.parseCommandMessage('!removelistitem cola / a');
    await dispatcher.executeCommand({ chat: chat.client, channel, user: CHAT_USERS.broadcaster, command: removeCommand, value: removeValue });
    await vi.waitFor(() => expect(chat.messages()).toContain('Quitado Ana de cola'));
    expect(await remainingKeys()).toEqual([]);
  });

  it('removes expired items, says the action response, and waits between items', async () => {
    await createList('Chau {ITEM.value} de {LIST_NAME}', ['a', 'b', 'c']);
    await ageItems(['a', 'b'], DAY);
    expiration.start();
    await waitForCheck();
    await vi.waitFor(async () => expect(await remainingKeys()).toEqual(['c']));
    await vi.waitFor(() => expect(chat.messages()).toEqual(['Chau V-a de cola', 'Chau V-b de cola']));
    expect(system.delay.mock.calls).toEqual([[1000]]);
    expect(logger.info).toHaveBeenCalledWith('Expired list item "a" of list "cola" removed.');
  });

  it('removes expired items without saying anything when there is no action', async () => {
    await createList(undefined, ['a']);
    await ageItems(['a'], DAY);
    expiration.start();
    await vi.waitFor(async () => expect(await remainingKeys()).toEqual([]));
    expect(chat.say).not.toHaveBeenCalled();
  });

  it('removes the item silently when the action answers true', async () => {
    await createList('{command=(!si)}', ['a']);
    await ageItems(['a'], DAY);
    expiration.start();
    await vi.waitFor(async () => expect(await remainingKeys()).toEqual([]));
    expect(chat.say).not.toHaveBeenCalled();
  });

  it('keeps the item silently when the action answers false', async () => {
    await createList('{command=(!no)}', ['b']);
    await ageItems(['b'], DAY);
    expiration.start();
    await vi.waitFor(() => expect(logger.warn).toHaveBeenCalledWith('Expired list item "b" of list "cola" kept: its action failed or answered false.'));
    expect(await remainingKeys()).toEqual(['b']);
    expect(chat.say).not.toHaveBeenCalled();
  });

  it('keeps the item when the endpoint fails', async () => {
    network.use(http.post('https://api.example.com/expire', () => HttpResponse.json({ error: true }, { status: 500 })));
    await admin('!addlist cola / 1d / url=(https://api.example.com/expire POST body={key={ITEM.key}} response="ok")');
    await admin('!addlistitem cola / {"key":"a","value":"A"}');
    await ageItems(['a'], DAY);
    expiration.start();
    await vi.waitFor(() => expect(logger.warn).toHaveBeenCalled());
    expect(await remainingKeys()).toEqual(['a']);
  });

  it('logs action errors per item and continues with the next one', async () => {
    await createList('Chau', ['a']);
    await execute("UPDATE chat_list SET on_expire_action = '{command=(!noexiste)}'");
    await ageItems(['a'], DAY);
    expiration.start();
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalledWith(expect.stringMatching(/^Failed to expire list item "a" of list "cola": /)));
    expect(await remainingKeys()).toEqual(['a']);
  });

  it('logs when the expired items cannot be read', async () => {
    await execute('DROP TABLE chat_list_item');
    expiration.start();
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalledWith('Failed to check expired list items:', expect.any(Error)));
  });

  it('stops checking when stopped', async () => {
    expiration.start();
    expect(vi.getTimerCount()).toBe(1);
    expiration.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('checks again every day and replaces the previous interval when started again', async () => {
    await createList('Chau {ITEM.key}', ['a']);
    expiration.start();
    expiration.start();
    expect(vi.getTimerCount()).toBe(1);
    await vi.waitFor(async () => expect(await remainingKeys()).toEqual(['a']));

    await ageItems(['a'], DAY);
    await vi.advanceTimersByTimeAsync(DAY);
    await vi.waitFor(() => expect(chat.messages()).toEqual(['Chau a']));
    expect(await remainingKeys()).toEqual([]);
  });
});
