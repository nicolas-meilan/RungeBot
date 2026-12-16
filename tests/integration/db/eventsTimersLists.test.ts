import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootApp, execute, query, getBootedRepos, OWNER_USER_ID, getBootedServices } from '../../helpers/app';
import { normalizeChatListItem } from '@runge-bot/core/useCases/lists';

beforeEach(async () => {
  await bootApp();
});

describe('chat events', () => {
  it('stores, replaces, reads, and removes an event per source and key', async () => {
    const events = getBootedRepos().chatEvents;
    await expect(getBootedServices().events.addEvent(OWNER_USER_ID, 'eventsub', ' OnSub ', ' Gracias {USER.username}\u0007 ', ' desc ')).resolves.toEqual({
      sourceType: 'eventsub',
      eventKey: 'onsub',
      action: 'Gracias {USER.username}',
      description: 'desc',
    });
    await getBootedServices().events.addEvent(OWNER_USER_ID, 'eventsub', 'onsub', 'Otra acción');
    await getBootedServices().events.addEvent(OWNER_USER_ID, 'powerup', 'onsub', 'Recompensa con el mismo nombre');

    await expect(events.getChatEvent(OWNER_USER_ID, 'eventsub', 'ONSUB')).resolves.toEqual({
      sourceType: 'eventsub',
      eventKey: 'onsub',
      action: 'Otra acción',
      description: '',
    });
    await expect(events.getChatEvent(OWNER_USER_ID, 'powerup', 'onsub')).resolves.toMatchObject({ action: 'Recompensa con el mismo nombre' });
    await expect(getBootedServices().events.removeEvent(OWNER_USER_ID, 'eventsub', 'OnSub')).resolves.toBe('onsub');
    await expect(events.getChatEvent(OWNER_USER_ID, 'eventsub', 'onsub')).resolves.toBeUndefined();
    await expect(getBootedServices().events.removeEvent(OWNER_USER_ID, 'eventsub', 'onsub')).rejects.toThrow('Event onsub not found.');
  });

  it('validates events', async () => {
    await expect(getBootedServices().events.addEvent(OWNER_USER_ID, 'eventsub', '  ', 'x')).rejects.toThrow('The event name must have between 1 and 120 characters.');
    await expect(getBootedServices().events.addEvent(OWNER_USER_ID, 'eventsub', 'x'.repeat(121), 'x')).rejects.toThrow('between 1 and 120');
    await expect(getBootedServices().events.addEvent(OWNER_USER_ID, 'eventsub', 'k', ' ')).rejects.toThrow('The event action must have between 1 and 4000 characters.');
    await expect(getBootedServices().events.addEvent(OWNER_USER_ID, 'eventsub', 'k', 'x'.repeat(4_001))).rejects.toThrow('between 1 and 4000');
    await expect(getBootedServices().events.addEvent(OWNER_USER_ID, 'eventsub', 'k', 'x', 'd'.repeat(501))).rejects.toThrow('cannot be longer than 500');
    await expect(getBootedServices().events.addEvent(999, 'eventsub', 'k', 'x')).rejects.toThrow('The broadcaster is not set up to save events.');
  });
});

describe('chat timers', () => {
  it('normalizes names and minutes, and replaces a timer with the same name', async () => {
    const timers = getBootedRepos().chatTimers;
    await expect(getBootedServices().timers.addTimer(OWNER_USER_ID, ' Follow Reminder ', ' 15 ', ' Seguime! ', ' d ')).resolves.toEqual({
      name: 'follow_reminder',
      intervalMinutes: 15,
      action: 'Seguime!',
      description: 'd',
    });
    await getBootedServices().timers.addTimer(OWNER_USER_ID, 'follow_reminder', 30, 'Nuevo texto');
    await getBootedServices().timers.addTimer(OWNER_USER_ID, 'a_first', 1440, 'x');

    await expect(timers.getChatTimers(OWNER_USER_ID)).resolves.toEqual([
      { name: 'a_first', intervalMinutes: 1440, action: 'x', description: '' },
      { name: 'follow_reminder', intervalMinutes: 30, action: 'Nuevo texto', description: '' },
    ]);
    await expect(timers.getChatTimer(OWNER_USER_ID, 'follow_reminder')).resolves.toMatchObject({ intervalMinutes: 30 });
    await expect(timers.getChatTimers(999)).resolves.toEqual([]);
  });

  it('removes timers', async () => {
    await getBootedServices().timers.addTimer(OWNER_USER_ID, 't', 5, 'x');
    await expect(getBootedServices().timers.removeTimer(OWNER_USER_ID, 'T')).resolves.toBe('t');
    await expect(getBootedServices().timers.removeTimer(OWNER_USER_ID, 't')).rejects.toThrow('Timer t not found.');
  });

  it.each([
    ['bad-name!', 5, 'The timer name must have between 1 and 60 letters'],
    ['x'.repeat(61), 5, 'The timer name must have between 1 and 60 letters'],
    ['ok', 0, 'The timer minutes must be a whole number between 1 and 1440.'],
    ['ok', 1441, 'between 1 and 1440'],
    ['ok', '2.5', 'between 1 and 1440'],
    ['ok', 'abc', 'between 1 and 1440'],
  ])('rejects the timer %j every %j minutes', async (name, minutes, message) => {
    await expect(getBootedServices().timers.addTimer(OWNER_USER_ID, name, minutes, 'x')).rejects.toThrow(message);
  });

  it('validates texts and the owner', async () => {
    await expect(getBootedServices().timers.addTimer(OWNER_USER_ID, 'ok', 5, '  ')).rejects.toThrow('The timer action must have between 1 and 4000 characters.');
    await expect(getBootedServices().timers.addTimer(OWNER_USER_ID, 'ok', 5, 'x', 'd'.repeat(501))).rejects.toThrow('cannot be longer than 500');
    await expect(getBootedServices().timers.addTimer(999, 'ok', 5, 'x')).rejects.toThrow('The broadcaster is not set up to save timers.');
  });
});

describe('chat lists', () => {
  type Lists = import('@runge-bot/core/domain/ports').Repositories['chatLists'];
  let lists: Lists;

  beforeEach(async () => {
    lists = getBootedRepos().chatLists;
  });

  afterEach(() => vi.useRealTimers());

  it('creates a list once, with spaces in the name stored as underscores', async () => {
    await expect(getBootedServices().lists.saveList(OWNER_USER_ID, ' cola   de juego ')).resolves.toBe(true);
    await expect(getBootedServices().lists.saveList(OWNER_USER_ID, 'cola de juego')).resolves.toBe(false);
    expect(await query('SELECT name, is_available FROM chat_list')).toEqual([{ name: 'cola_de_juego', is_available: 1 }]);
  });

  it('stores list names in lowercase and finds them in any case', async () => {
    await expect(getBootedServices().lists.saveList(OWNER_USER_ID, 'Cola_1')).resolves.toBe(true);
    await expect(getBootedServices().lists.saveList(OWNER_USER_ID, 'COLA_1')).resolves.toBe(false);
    await getBootedServices().lists.addItem(OWNER_USER_ID, 'cola_1', { key: 'ana', value: 'Ana' });
    expect(await query('SELECT name FROM chat_list')).toEqual([{ name: 'cola_1' }]);
    expect((await lists.getChatLists(OWNER_USER_ID)).cola_1.map(({ key }) => key)).toEqual(['ana']);
  });

  it('adds initial items when creating and to an existing list unless duplicate keys are denied', async () => {
    await expect(getBootedServices().lists.saveList(OWNER_USER_ID, 'q', { initialItem: { key: 'ana', value: 'Ana' } })).resolves.toBe(true);
    await expect(getBootedServices().lists.saveList(OWNER_USER_ID, 'q', { initialItem: { key: 'beto', value: 'Beto' } })).resolves.toBe(true);
    await expect(getBootedServices().lists.saveList(OWNER_USER_ID, 'q', { initialItem: { key: 'ana', value: 'Otra' } })).resolves.toBe(true);
    const items = (await lists.getChatLists(OWNER_USER_ID)).q;
    expect(items.map(({ key, value }) => [key, value])).toEqual([['ana', 'Ana'], ['beto', 'Beto'], ['ana', 'Otra']]);
  });

  it('sets, changes, and removes the expiration of a list', async () => {
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'q', { expiration: { minutes: 60, action: 'Chau {ITEM.value}' } });
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'q', { expiration: { minutes: 30 } });
    expect(await query('SELECT expire_after_minutes, on_expire_action FROM chat_list')).toEqual([
      { expire_after_minutes: 30, on_expire_action: 'Chau {ITEM.value}' },
    ]);
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'q', { expiration: null });
    expect(await query('SELECT expire_after_minutes, on_expire_action FROM chat_list')).toEqual([
      { expire_after_minutes: null, on_expire_action: null },
    ]);
  });

  it('validates list names and requires the owner', async () => {
    await expect(getBootedServices().lists.saveList(OWNER_USER_ID, '   ')).rejects.toThrow('The list name must have between 1 and 100 characters.');
    await expect(getBootedServices().lists.saveList(OWNER_USER_ID, 'x'.repeat(101))).rejects.toThrow('between 1 and 100');
    await expect(getBootedServices().lists.saveList(OWNER_USER_ID, '__proto__')).rejects.toThrow('That list name is reserved.');
    for (const name of ['año', 'canción', 'cola-juego', 'cola!']) {
      await expect(getBootedServices().lists.saveList(OWNER_USER_ID, name))
        .rejects.toThrow(`The list name "${name}" is not valid: use only letters (a-z), numbers, and _.`);
    }
    await expect(getBootedServices().lists.saveList(999, 'q')).rejects.toThrow('The channel profile is not set up.');
  });

  it('rejects repeated keys only when the list setting is enabled', async () => {
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'q', { denyDuplicateKeys: true });
    await expect(getBootedServices().lists.addItem(OWNER_USER_ID, 'q', { key: 1, value: 'uno', extra: { a: 1 } })).resolves.toBe(1);
    await expect(getBootedServices().lists.addItem(OWNER_USER_ID, 'q', { key: '1', value: 'repetido' })).resolves.toBe(false);
    await expect(getBootedServices().lists.addItem(OWNER_USER_ID, 'q', { 'the key': 'x', key: 2, value: true })).resolves.toBe(2);
    const [first, second] = (await lists.getChatLists(OWNER_USER_ID)).q;
    expect(first).toEqual({ key: 1, value: 'uno', extra: { a: 1 }, timestamp: expect.any(Number) });
    expect(second).toMatchObject({ the_key: 'x', key: 2, value: true });
  });

  it('allows repeated keys by default and stores list actions and settings', async () => {
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'q', { onAddAction: 'Hola {ITEM.key}', onRemoveAction: 'Chau {ITEM.value}' });
    await expect(getBootedServices().lists.addItem(OWNER_USER_ID, 'q', { key: 'ana', value: 'Ana' })).resolves.toBe(1);
    await expect(getBootedServices().lists.addItem(OWNER_USER_ID, 'q', { key: 'ana', value: 'Otra' })).resolves.toBe(2);
    expect(await lists.getChatListDetails(OWNER_USER_ID)).toMatchObject([{
      name: 'q', denyDuplicateKeys: false, onAddAction: 'Hola {ITEM.key}', onRemoveAction: 'Chau {ITEM.value}',
    }]);
  });

  it('lets the panel identify each repeated key separately for editing and removal', async () => {
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'q');
    await getBootedServices().lists.addItem(OWNER_USER_ID, 'q', { key: 'same', value: 'First' });
    await getBootedServices().lists.addItem(OWNER_USER_ID, 'q', { key: 'same', value: 'Second' });
    const details = (await lists.getChatListDetails(OWNER_USER_ID))[0];
    const [firstId, secondId] = details.itemIds;
    await expect(getBootedServices().lists.updateItemById(OWNER_USER_ID, secondId, { value: 'Updated' })).resolves.toBe(true);
    await expect(getBootedServices().lists.removeItemById(OWNER_USER_ID, firstId)).resolves.toBe(true);
    expect((await lists.getChatListDetails(OWNER_USER_ID))[0].items).toEqual([
      expect.objectContaining({ key: 'same', value: 'Updated' }),
    ]);
  });

  it('rejects items for missing or closed lists, and closed lists keep accepting updates', async () => {
    await expect(getBootedServices().lists.addItem(OWNER_USER_ID, 'nope', { key: 1, value: 1 }))
      .rejects.toThrow('The list "nope" does not exist. Create it first with !addlist.');
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'q', { initialItem: { key: 'a', value: 'A' } });
    await expect(getBootedServices().lists.setAvailability(OWNER_USER_ID, 'q', false)).resolves.toBe(true);
    await expect(lists.getChatListAvailability(OWNER_USER_ID, 'q')).resolves.toBe(false);
    await expect(getBootedServices().lists.addItem(OWNER_USER_ID, 'q', { key: 'b', value: 'B' })).rejects.toThrow('The list "q" is off and does not accept items.');
    await expect(getBootedServices().lists.saveList(OWNER_USER_ID, 'q', { initialItem: { key: 'b', value: 'B' } })).rejects.toThrow('is off and does not accept items');
    await expect(getBootedServices().lists.updateItem(OWNER_USER_ID, 'q', 'a', { value: 'A2' })).resolves.toBe(true);
    await expect(getBootedServices().lists.setAvailability(OWNER_USER_ID, 'nope', true)).resolves.toBe(false);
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
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'q', { initialItem: { key: 'a', value: 'A', points: 1 } });
    await expect(getBootedServices().lists.updateItem(OWNER_USER_ID, 'q', 'a', { points: 5, rank: 'gold' })).resolves.toBe(true);
    expect((await lists.getChatLists(OWNER_USER_ID)).q[0]).toMatchObject({ key: 'a', value: 'A', points: 5, rank: 'gold' });
    await expect(getBootedServices().lists.updateItem(OWNER_USER_ID, 'q', 'zzz', { points: 1 })).resolves.toBe(false);
    await expect(getBootedServices().lists.updateItem(OWNER_USER_ID, 'q', 'a', { key: 'b' })).rejects.toThrow('The "key" property of an item cannot be changed.');
    await expect(getBootedServices().lists.updateItem(OWNER_USER_ID, 'q', 'a', [1])).rejects.toThrow('The item changes must be a JSON object.');
    await expect(getBootedServices().lists.updateItem(OWNER_USER_ID, 'nope', 'a', {})).rejects.toThrow('The list "nope" does not exist.');
  });

  it('removes items, cleans, and removes lists', async () => {
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'q', { initialItem: { key: 'a', value: 'A' } });
    await getBootedServices().lists.addItem(OWNER_USER_ID, 'q', { key: 'b', value: 'B' });
    await getBootedServices().lists.addItem(OWNER_USER_ID, 'q', { key: 'c', value: 'C' });

    await expect(getBootedServices().lists.removeItem(OWNER_USER_ID, 'q', 'b')).resolves.toBe(true);
    await expect(getBootedServices().lists.removeItem(OWNER_USER_ID, 'q', 'b')).resolves.toBe(false);
    await expect(getBootedServices().lists.addItem(OWNER_USER_ID, 'q', { key: 'd', value: 'D' })).resolves.toBe(4);
    await expect(getBootedServices().lists.cleanList(OWNER_USER_ID, 'q')).resolves.toBe(3);
    await expect(getBootedServices().lists.removeList(OWNER_USER_ID, 'q')).resolves.toBe(true);
    await expect(getBootedServices().lists.removeList(OWNER_USER_ID, 'q')).resolves.toBe(false);
    await expect(getBootedServices().lists.removeItem(OWNER_USER_ID, 'q', 'a')).rejects.toThrow('does not exist');
    await expect(getBootedServices().lists.cleanList(OWNER_USER_ID, 'q')).rejects.toThrow('does not exist');
  });

  it('projects lists for templates as arrays of each field, aligned by position', async () => {
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'players', { initialItem: { key: 'a', value: 'Ana', points: 3 } });
    await getBootedServices().lists.addItem(OWNER_USER_ID, 'players', { key: 'b', value: 'Beto' });
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'empty');
    await getBootedServices().lists.setAvailability(OWNER_USER_ID, 'empty', false);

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
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'q', { initialItem: { key: 'old', value: 'Old' }, expiration: { minutes: 60, action: 'bye' } });
    vi.setSystemTime(new Date('2026-01-01T00:30:00Z'));
    await getBootedServices().lists.addItem(OWNER_USER_ID, 'q', { key: 'new', value: 'New' });
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'forever', { initialItem: { key: 'x', value: 'X' } });

    const start = new Date('2026-01-01T00:00:00Z').getTime();
    await expect(lists.getExpiredChatListItems(OWNER_USER_ID, start + 59 * 60_000)).resolves.toEqual([]);
    const expired = await lists.getExpiredChatListItems(OWNER_USER_ID, start + 60 * 60_000);
    expect(expired).toEqual([{ itemId: expect.any(Number), listName: 'q', action: 'bye', item: { key: 'old', value: 'Old', timestamp: start } }]);
    expect(await lists.getExpiredChatListItems(OWNER_USER_ID, start + 120 * 60_000)).toHaveLength(2);

    await lists.removeChatListItemById(OWNER_USER_ID, expired[0].itemId);
    expect((await lists.getChatLists(OWNER_USER_ID)).q.map(({ key }) => key)).toEqual(['new']);
  });

  it('rolls back a failed save', async () => {
    await execute(`CREATE TRIGGER fail_item BEFORE INSERT ON chat_list_item BEGIN SELECT RAISE(ABORT, 'forced failure'); END`);
    await expect(getBootedServices().lists.saveList(OWNER_USER_ID, 'q', { initialItem: { key: 'a', value: 'A' } })).rejects.toThrow('forced failure');
    expect(await query('SELECT * FROM chat_list')).toEqual([]);
    await execute('DROP TRIGGER fail_item');
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'q');
    await execute(`CREATE TRIGGER fail_item BEFORE INSERT ON chat_list_item BEGIN SELECT RAISE(ABORT, 'forced failure'); END`);
    await expect(getBootedServices().lists.addItem(OWNER_USER_ID, 'q', { key: 'a', value: 'A' })).rejects.toThrow('forced failure');
    await expect(getBootedServices().lists.saveList(OWNER_USER_ID, 'other')).resolves.toBe(true);
  });

  it('runs concurrent saves one transaction at a time, without mixing other queries into them', async () => {
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'q');
    const keys = ['a', 'b', 'c', 'd', 'e'];
    const results = await Promise.all([
      ...keys.map((key) => getBootedServices().lists.addItem(OWNER_USER_ID, 'q', { key, value: key })),
      getBootedServices().lists.saveList(OWNER_USER_ID, 'other', { initialItem: { key: 'x', value: 'X' } }),
      getBootedServices().lists.addItem(OWNER_USER_ID, 'q', { key: 'a', value: 'repeated' }),
      getBootedServices().timers.addTimer(OWNER_USER_ID, 'redes', 5, 'Seguime'),
    ]);
    expect(results.slice(0, keys.length).sort()).toEqual([1, 2, 3, 4, 5]);
    expect(results.slice(keys.length, keys.length + 2)).toEqual([true, 6]);
    const all = await lists.getChatLists(OWNER_USER_ID);
    expect(all.q.map(({ key }) => key).sort()).toEqual(['a', 'a', 'b', 'c', 'd', 'e']);
    expect(all.other.map(({ key }) => key)).toEqual(['x']);
  });
});
