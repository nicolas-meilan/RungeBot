import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootApp, execute, query, getBootedRepos, OWNER_USER_ID } from '../../helpers/app';
import { normalizeChatListItem } from '../../../src/db/chatLists';

beforeEach(async () => {
  await bootApp();
});

describe('chat events', () => {
  it('stores, replaces, reads, and removes an event per source and key', async () => {
    const events = getBootedRepos().chatEvents;
    await expect(events.addChatEvent(OWNER_USER_ID, 'eventsub', ' OnSub ', ' Gracias {USER.username}\u0007 ', ' desc ')).resolves.toEqual({
      sourceType: 'eventsub',
      eventKey: 'onsub',
      action: 'Gracias {USER.username}',
      description: 'desc',
    });
    await events.addChatEvent(OWNER_USER_ID, 'eventsub', 'onsub', 'Otra acción');
    await events.addChatEvent(OWNER_USER_ID, 'powerup', 'onsub', 'Recompensa con el mismo nombre');

    await expect(events.getChatEvent(OWNER_USER_ID, 'eventsub', 'ONSUB')).resolves.toEqual({
      sourceType: 'eventsub',
      eventKey: 'onsub',
      action: 'Otra acción',
      description: '',
    });
    await expect(events.getChatEvent(OWNER_USER_ID, 'powerup', 'onsub')).resolves.toMatchObject({ action: 'Recompensa con el mismo nombre' });
    await expect(events.removeChatEvent(OWNER_USER_ID, 'eventsub', 'OnSub')).resolves.toBe(true);
    await expect(events.getChatEvent(OWNER_USER_ID, 'eventsub', 'onsub')).resolves.toBeUndefined();
    await expect(events.removeChatEvent(OWNER_USER_ID, 'eventsub', 'onsub')).rejects.toThrow('Event onsub not found.');
  });

  it('validates events', async () => {
    const events = getBootedRepos().chatEvents;
    await expect(events.addChatEvent(OWNER_USER_ID, 'eventsub', '  ', 'x')).rejects.toThrow('The event name must have between 1 and 120 characters.');
    await expect(events.addChatEvent(OWNER_USER_ID, 'eventsub', 'x'.repeat(121), 'x')).rejects.toThrow('between 1 and 120');
    await expect(events.addChatEvent(OWNER_USER_ID, 'eventsub', 'k', ' ')).rejects.toThrow('The event action must have between 1 and 4000 characters.');
    await expect(events.addChatEvent(OWNER_USER_ID, 'eventsub', 'k', 'x'.repeat(4_001))).rejects.toThrow('between 1 and 4000');
    await expect(events.addChatEvent(OWNER_USER_ID, 'eventsub', 'k', 'x', 'd'.repeat(501))).rejects.toThrow('cannot be longer than 500');
    await expect(events.addChatEvent(999, 'eventsub', 'k', 'x')).rejects.toThrow('The broadcaster is not set up to save events.');
  });
});

describe('chat timers', () => {
  it('normalizes names and minutes, and replaces a timer with the same name', async () => {
    const timers = getBootedRepos().chatTimers;
    await expect(timers.addChatTimer(OWNER_USER_ID, ' Follow Reminder ', ' 15 ', ' Seguime! ', ' d ')).resolves.toEqual({
      name: 'follow_reminder',
      intervalMinutes: 15,
      action: 'Seguime!',
      description: 'd',
    });
    await timers.addChatTimer(OWNER_USER_ID, 'follow_reminder', 30, 'Nuevo texto');
    await timers.addChatTimer(OWNER_USER_ID, 'a_first', 1440, 'x');

    await expect(timers.getChatTimers(OWNER_USER_ID)).resolves.toEqual([
      { name: 'a_first', intervalMinutes: 1440, action: 'x', description: '' },
      { name: 'follow_reminder', intervalMinutes: 30, action: 'Nuevo texto', description: '' },
    ]);
    await expect(timers.getChatTimer(OWNER_USER_ID, 'Follow Reminder')).resolves.toMatchObject({ intervalMinutes: 30 });
    await expect(timers.getChatTimers(999)).resolves.toEqual([]);
  });

  it('removes timers', async () => {
    const timers = getBootedRepos().chatTimers;
    await timers.addChatTimer(OWNER_USER_ID, 't', 5, 'x');
    await expect(timers.removeChatTimer(OWNER_USER_ID, 'T')).resolves.toBe('t');
    await expect(timers.removeChatTimer(OWNER_USER_ID, 't')).rejects.toThrow('Timer t not found.');
  });

  it.each([
    ['bad-name!', 5, 'The timer name must have between 1 and 60 letters'],
    ['x'.repeat(61), 5, 'The timer name must have between 1 and 60 letters'],
    ['ok', 0, 'The timer minutes must be a whole number between 1 and 1440.'],
    ['ok', 1441, 'between 1 and 1440'],
    ['ok', '2.5', 'between 1 and 1440'],
    ['ok', 'abc', 'between 1 and 1440'],
  ])('rejects the timer %j every %j minutes', async (name, minutes, message) => {
    const timers = getBootedRepos().chatTimers;
    await expect(timers.addChatTimer(OWNER_USER_ID, name, minutes, 'x')).rejects.toThrow(message);
  });

  it('validates texts and the owner', async () => {
    const timers = getBootedRepos().chatTimers;
    await expect(timers.addChatTimer(OWNER_USER_ID, 'ok', 5, '  ')).rejects.toThrow('The timer action must have between 1 and 4000 characters.');
    await expect(timers.addChatTimer(OWNER_USER_ID, 'ok', 5, 'x', 'd'.repeat(501))).rejects.toThrow('cannot be longer than 500');
    await expect(timers.addChatTimer(999, 'ok', 5, 'x')).rejects.toThrow('The broadcaster is not set up to save timers.');
  });
});

describe('chat lists', () => {
  type Lists = import('../../../src/domain/ports').Repositories['chatLists'];
  let lists: Lists;

  beforeEach(async () => {
    lists = getBootedRepos().chatLists;
  });

  afterEach(() => vi.useRealTimers());

  it('creates a list once, with spaces in the name stored as underscores', async () => {
    await expect(lists.saveChatList(OWNER_USER_ID, ' cola   de juego ')).resolves.toBe(true);
    await expect(lists.saveChatList(OWNER_USER_ID, 'cola de juego')).resolves.toBe(false);
    expect(await query('SELECT name, is_available FROM chat_list')).toEqual([{ name: 'cola_de_juego', is_available: 1 }]);
  });

  it('adds an initial item when creating and to an existing list, ignoring repeated keys', async () => {
    await expect(lists.saveChatList(OWNER_USER_ID, 'q', { initialItem: { key: 'ana', value: 'Ana' } })).resolves.toBe(true);
    await expect(lists.saveChatList(OWNER_USER_ID, 'q', { initialItem: { key: 'beto', value: 'Beto' } })).resolves.toBe(true);
    await expect(lists.saveChatList(OWNER_USER_ID, 'q', { initialItem: { key: 'ana', value: 'Otra' } })).resolves.toBe(false);
    const items = (await lists.getChatLists(OWNER_USER_ID)).q;
    expect(items.map(({ key, value }) => [key, value])).toEqual([['ana', 'Ana'], ['beto', 'Beto']]);
  });

  it('sets, changes, and removes the expiration of a list', async () => {
    await lists.saveChatList(OWNER_USER_ID, 'q', { expiration: { minutes: 60, action: 'Chau {ITEM.value}' } });
    await lists.saveChatList(OWNER_USER_ID, 'q', { expiration: { minutes: 30 } });
    expect(await query('SELECT expire_after_minutes, on_expire_action FROM chat_list')).toEqual([
      { expire_after_minutes: 30, on_expire_action: 'Chau {ITEM.value}' },
    ]);
    await lists.saveChatList(OWNER_USER_ID, 'q', { expiration: null });
    expect(await query('SELECT expire_after_minutes, on_expire_action FROM chat_list')).toEqual([
      { expire_after_minutes: null, on_expire_action: null },
    ]);
  });

  it('validates list names and requires the owner', async () => {
    await expect(lists.saveChatList(OWNER_USER_ID, '   ')).rejects.toThrow('The list name must have between 1 and 100 characters.');
    await expect(lists.saveChatList(OWNER_USER_ID, 'x'.repeat(101))).rejects.toThrow('between 1 and 100');
    await expect(lists.saveChatList(OWNER_USER_ID, '__proto__')).rejects.toThrow('That list name is reserved.');
    await expect(lists.saveChatList(999, 'q')).rejects.toThrow('The channel profile is not set up.');
  });

  it('adds unique items and returns their 1-based position', async () => {
    await lists.saveChatList(OWNER_USER_ID, 'q');
    await expect(lists.addUniqueChatListItem(OWNER_USER_ID, 'q', { key: 1, value: 'uno', extra: { a: 1 } })).resolves.toBe(1);
    await expect(lists.addUniqueChatListItem(OWNER_USER_ID, 'q', { key: '1', value: 'repetido' })).resolves.toBe(false);
    await expect(lists.addUniqueChatListItem(OWNER_USER_ID, 'q', { 'the key': 'x', key: 2, value: true })).resolves.toBe(2);
    const [first, second] = (await lists.getChatLists(OWNER_USER_ID)).q;
    expect(first).toEqual({ key: 1, value: 'uno', extra: { a: 1 }, timestamp: expect.any(Number) });
    expect(second).toMatchObject({ the_key: 'x', key: 2, value: true });
  });

  it('rejects items for missing or closed lists, and closed lists keep accepting updates', async () => {
    await expect(lists.addUniqueChatListItem(OWNER_USER_ID, 'nope', { key: 1, value: 1 }))
      .rejects.toThrow('The list "nope" does not exist. Create it first with !addlist.');
    await lists.saveChatList(OWNER_USER_ID, 'q', { initialItem: { key: 'a', value: 'A' } });
    await expect(lists.setChatListAvailability(OWNER_USER_ID, 'q', false)).resolves.toBe(true);
    await expect(lists.getChatListAvailability(OWNER_USER_ID, 'q')).resolves.toBe(false);
    await expect(lists.addUniqueChatListItem(OWNER_USER_ID, 'q', { key: 'b', value: 'B' })).rejects.toThrow('The list "q" is off and does not accept items.');
    await expect(lists.saveChatList(OWNER_USER_ID, 'q', { initialItem: { key: 'b', value: 'B' } })).rejects.toThrow('is off and does not accept items');
    await expect(lists.updateChatListItem(OWNER_USER_ID, 'q', 'a', { value: 'A2' })).resolves.toBe(true);
    await expect(lists.setChatListAvailability(OWNER_USER_ID, 'nope', true)).resolves.toBe(false);
    await expect(lists.getChatListAvailability(OWNER_USER_ID, 'nope')).resolves.toBeUndefined();
  });

  it.each([
    [null, 'Each list item must be a JSON object.'],
    [[1], 'Each list item must be a JSON object.'],
    [{ key: 1 }, 'Each item needs the "key" and "value" properties.'],
    [{ key: { nested: true }, value: 1 }, 'must be single values'],
    [{ key: null, value: 1 }, 'must be single values'],
    [{ key: 1, value: 1, timestamp: 5 }, '"timestamp" is a reserved property'],
    [{ key: 1, value: 1, 'a b': 1, a_b: 2 }, 'cannot be empty or repeat each other'],
    [{ key: 1, value: 1, ' ': 1 }, 'cannot be empty or repeat each other'],
    [JSON.parse('{"key":1,"value":1,"__proto__":{"x":1}}'), 'The item has a reserved property.'],
  ])('rejects the item %j', (item, message) => {
    expect(() => normalizeChatListItem(item)).toThrow(message);
  });

  it('updates items by key without changing the key', async () => {
    await lists.saveChatList(OWNER_USER_ID, 'q', { initialItem: { key: 'a', value: 'A', points: 1 } });
    await expect(lists.updateChatListItem(OWNER_USER_ID, 'q', 'a', { points: 5, rank: 'gold' })).resolves.toBe(true);
    expect((await lists.getChatLists(OWNER_USER_ID)).q[0]).toMatchObject({ key: 'a', value: 'A', points: 5, rank: 'gold' });
    await expect(lists.updateChatListItem(OWNER_USER_ID, 'q', 'zzz', { points: 1 })).resolves.toBe(false);
    await expect(lists.updateChatListItem(OWNER_USER_ID, 'q', 'a', { key: 'b' })).rejects.toThrow('The "key" property of an item cannot be changed.');
    await expect(lists.updateChatListItem(OWNER_USER_ID, 'q', 'a', [1])).rejects.toThrow('The item changes must be a JSON object.');
    await expect(lists.updateChatListItem(OWNER_USER_ID, 'nope', 'a', {})).rejects.toThrow('The list "nope" does not exist.');
  });

  it('removes items, cleans, and removes lists', async () => {
    await lists.saveChatList(OWNER_USER_ID, 'q', { initialItem: { key: 'a', value: 'A' } });
    await lists.addUniqueChatListItem(OWNER_USER_ID, 'q', { key: 'b', value: 'B' });
    await lists.addUniqueChatListItem(OWNER_USER_ID, 'q', { key: 'c', value: 'C' });

    await expect(lists.removeChatListItem(OWNER_USER_ID, 'q', 'b')).resolves.toBe(true);
    await expect(lists.removeChatListItem(OWNER_USER_ID, 'q', 'b')).resolves.toBe(false);
    await expect(lists.addUniqueChatListItem(OWNER_USER_ID, 'q', { key: 'd', value: 'D' })).resolves.toBe(4);
    await expect(lists.cleanChatList(OWNER_USER_ID, 'q')).resolves.toBe(3);
    await expect(lists.removeChatList(OWNER_USER_ID, 'q')).resolves.toBe(true);
    await expect(lists.removeChatList(OWNER_USER_ID, 'q')).resolves.toBe(false);
    await expect(lists.removeChatListItem(OWNER_USER_ID, 'q', 'a')).rejects.toThrow('does not exist');
    await expect(lists.cleanChatList(OWNER_USER_ID, 'q')).rejects.toThrow('does not exist');
  });

  it('projects lists for templates as arrays of each field, aligned by position', async () => {
    await lists.saveChatList(OWNER_USER_ID, 'players', { initialItem: { key: 'a', value: 'Ana', points: 3 } });
    await lists.addUniqueChatListItem(OWNER_USER_ID, 'players', { key: 'b', value: 'Beto' });
    await lists.saveChatList(OWNER_USER_ID, 'empty');
    await lists.setChatListAvailability(OWNER_USER_ID, 'empty', false);

    const data = await lists.getChatListTemplateData(OWNER_USER_ID);
    expect({ ...data.players }).toEqual({
      ison: true,
      key: ['a', 'b'],
      value: ['Ana', 'Beto'],
      points: [3, 'void'],
      timestamp: [expect.any(Number), expect.any(Number)],
    });
    expect({ ...data.empty }).toEqual({ ison: false, key: [], value: [] });
    expect(Object.getPrototypeOf(data)).toBeNull();
  });

  it('finds items whose list expiration has passed, oldest first', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    await lists.saveChatList(OWNER_USER_ID, 'q', { initialItem: { key: 'old', value: 'Old' }, expiration: { minutes: 60, action: 'bye' } });
    vi.setSystemTime(new Date('2026-01-01T00:30:00Z'));
    await lists.addUniqueChatListItem(OWNER_USER_ID, 'q', { key: 'new', value: 'New' });
    await lists.saveChatList(OWNER_USER_ID, 'forever', { initialItem: { key: 'x', value: 'X' } });

    const start = new Date('2026-01-01T00:00:00Z').getTime();
    await expect(lists.getExpiredChatListItems(OWNER_USER_ID, start + 59 * 60_000)).resolves.toEqual([]);
    const expired = await lists.getExpiredChatListItems(OWNER_USER_ID, start + 60 * 60_000);
    expect(expired).toEqual([{ itemId: expect.any(Number), listName: 'q', action: 'bye', item: { key: 'old', value: 'Old', timestamp: start } }]);
    expect(await lists.getExpiredChatListItems(OWNER_USER_ID, start + 120 * 60_000)).toHaveLength(2);

    await lists.removeChatListItemById(expired[0].itemId);
    expect((await lists.getChatLists(OWNER_USER_ID)).q.map(({ key }) => key)).toEqual(['new']);
  });

  it('rolls back a failed save', async () => {
    await execute(`CREATE TRIGGER fail_item BEFORE INSERT ON chat_list_item BEGIN SELECT RAISE(ABORT, 'forced failure'); END`);
    await expect(lists.saveChatList(OWNER_USER_ID, 'q', { initialItem: { key: 'a', value: 'A' } })).rejects.toThrow('forced failure');
    expect(await query('SELECT * FROM chat_list')).toEqual([]);
    await execute('DROP TRIGGER fail_item');
    await lists.saveChatList(OWNER_USER_ID, 'q');
    await execute(`CREATE TRIGGER fail_item BEFORE INSERT ON chat_list_item BEGIN SELECT RAISE(ABORT, 'forced failure'); END`);
    await expect(lists.addUniqueChatListItem(OWNER_USER_ID, 'q', { key: 'a', value: 'A' })).rejects.toThrow('forced failure');
    await expect(lists.saveChatList(OWNER_USER_ID, 'other')).resolves.toBe(true);
  });

  it('runs concurrent saves one transaction at a time, without mixing other queries into them', async () => {
    await lists.saveChatList(OWNER_USER_ID, 'q');
    const keys = ['a', 'b', 'c', 'd', 'e'];
    const results = await Promise.all([
      ...keys.map((key) => lists.addUniqueChatListItem(OWNER_USER_ID, 'q', { key, value: key })),
      lists.saveChatList(OWNER_USER_ID, 'other', { initialItem: { key: 'x', value: 'X' } }),
      lists.addUniqueChatListItem(OWNER_USER_ID, 'q', { key: 'a', value: 'repeated' }),
      getBootedRepos().chatTimers.addChatTimer(OWNER_USER_ID, 'redes', 5, 'Seguime'),
    ]);
    expect(results.slice(0, keys.length).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(results.slice(keys.length, keys.length + 2)).toEqual([true, false]);
    const all = await lists.getChatLists(OWNER_USER_ID);
    expect(all.q.map(({ key }) => key).sort()).toEqual(keys);
    expect(all.other.map(({ key }) => key)).toEqual(['x']);
  });
});
