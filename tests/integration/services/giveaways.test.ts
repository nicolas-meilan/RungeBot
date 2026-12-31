import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UserRole } from '@runge-bot/core/actions/userRoles';
import type { ChannelContext } from '@runge-bot/core/domain/channel';
import type { ChatUser } from '@runge-bot/core/domain/chat';
import type { GiveawaySettings } from '@runge-bot/core/domain/giveaway';
import type { GiveawayService } from '@runge-bot/core/useCases/giveaways';
import { bootApp, createTestChannel, getBootedRepos, OWNER_USER_ID, query } from '../../helpers/app';
import { CHAT_USERS, chatUser, createFakeChat, type FakeChat } from '../../helpers/chat';
import { DRAGON } from '../../helpers/giveaways';

let chat: FakeChat;
let channel: ChannelContext;
let giveaways: GiveawayService;
let handle: typeof import('@runge-bot/core/services/giveaways/giveawayChat').handleGiveawayMessage;
let describePhase: typeof import('@runge-bot/core/services/giveaways/giveawayChat').describeGiveawayPhase;
let now = 1_000_000;

const settings = (changes: Partial<GiveawaySettings> = {}): GiveawaySettings => ({
  prize: 'a keyboard', command: '!join', allowedRoles: [UserRole.BASIC], language: 'en', battle: { id: DRAGON.id, url: DRAGON.url }, crySeconds: 45, durationSeconds: 60, ...changes,
});
const current = async () => (await giveaways.getCurrent(OWNER_USER_ID))!;
const open = (changes?: Partial<GiveawaySettings>) => giveaways.open(OWNER_USER_ID, settings(changes));
const person = (number: number) => ({ twitchId: `9${number}`, name: `User${number}`, color: null });
const join = async (count: number) => { for (let i = 0; i < count; i += 1) await giveaways.join(OWNER_USER_ID, person(i)); };
const say = (text: string, user: ChatUser = CHAT_USERS.viewer) => handle({ chat: chat.client, channel, user, text });
/** The time passes until the phase ends by itself. */
const pass = (seconds: number) => {
  now += seconds * 1000;
  return giveaways.advance(OWNER_USER_ID);
};
/** To the moment when the finalist has to write. */
const fightUntilCry = async () => {
  await giveaways.fight(OWNER_USER_ID);
  await pass((await current()).fightSeconds);
};

beforeEach(async () => {
  now = 1_000_000;
  await bootApp();
  const { createGiveawayService } = await import('@runge-bot/core/useCases/giveaways');
  ({ handleGiveawayMessage: handle, describeGiveawayPhase: describePhase } = await import('@runge-bot/core/services/giveaways/giveawayChat'));
  chat = createFakeChat();
  // The last one of the list always wins: nothing is moved.
  giveaways = createGiveawayService(getBootedRepos(), { now: () => now, random: (max) => max - 1 });
  channel = createTestChannel();
  channel = { ...channel, services: { ...channel.services, giveaways } };
});

afterEach(() => vi.useRealTimers());

describe('opening a giveaway', () => {
  it('keeps its settings, and one at a time', async () => {
    await open();
    await expect(current()).resolves.toMatchObject({ prize: 'a keyboard', command: 'join', allowedRoles: ['BASIC'], phase: 'open', battle: { id: 'dragon' } });
    await expect(open()).rejects.toThrow('Another giveaway goes on. Finish it first.');
    await giveaways.cancel(OWNER_USER_ID);
    await expect(open({ command: 'enter' })).resolves.toMatchObject({ command: 'enter' });
  });

  it.each([
    ['!help', '!help is a command of the bot. Use another name to join.'],
    ['!sr', '!sr is a music command. Use another name to join.'],
    ['songs', '!songs is a music command. Use another name to join.'],
    ['!Hola', '!hola is already a command of the channel. Use another name to join.'],
    ['buenas', '!buenas is already a command of the channel. Use another name to join.'],
    ['two words', 'The command to join only has letters without accents, numbers, and underscores.'],
    ['', 'The command to join only has letters without accents, numbers, and underscores.'],
    ['a'.repeat(26), 'The command to join has at most 25 characters.'],
  ])('refuses the command %s', async (command, message) => {
    await channel.services.commands.addCommand(OWNER_USER_ID, ['hola', 'buenas'], { response: 'Hi' }, '');
    await expect(open({ command })).rejects.toThrow(message);
    await expect(giveaways.getCurrent(OWNER_USER_ID)).resolves.toBeUndefined();
  });

  it('refuses a new command, or an alias, with the name people join with, until it ends', async () => {
    await open();
    const { commands } = channel.services;
    await expect(commands.addCommand(OWNER_USER_ID, ['join'], { response: 'Hi' }, '')).rejects.toThrow('!join is the command to join the current giveaway.');
    await expect(commands.addCommand(OWNER_USER_ID, ['other', 'join'], { response: 'Hi' }, '')).rejects.toThrow('!join is the command to join the current giveaway.');
    await giveaways.cancel(OWNER_USER_ID);
    await expect(commands.addCommand(OWNER_USER_ID, ['join'], { response: 'Hi' }, '')).resolves.not.toThrow();
  });

  it('needs a prize and a time that exists', async () => {
    await expect(open({ prize: '  ' })).rejects.toThrow('Write what the giveaway is for.');
    await expect(open({ prize: 'x'.repeat(101) })).rejects.toThrow('The prize has at most 100 characters.');
    await expect(open({ crySeconds: 7 })).rejects.toThrow('That time to write is not valid.');
    for (const durationSeconds of [34, 60.5, 601]) await expect(open({ durationSeconds })).rejects.toThrow('The fight lasts from 1 to 10 minutes.');
  });
});

describe('joining from the chat', () => {
  it('takes each person once, in silence, and leaves the rest of the messages alone', async () => {
    await expect(say('!join')).resolves.toBe(false);
    await open();
    await expect(say('!join', chatUser({ id: '7', username: 'ana', displayName: 'Ana', color: '#ff0000' }))).resolves.toBe(true);
    await expect(say('!JOIN please', CHAT_USERS.vip)).resolves.toBe(true);
    await say('!join', CHAT_USERS.vip);
    await expect(say('hello')).resolves.toBe(false);
    await expect(say('!joined')).resolves.toBe(false);
    const people = await giveaways.getLastPeople(await current(), 10);
    expect(people.map(({ name, color }) => [name, color])).toEqual([['Vippy', null], ['Ana', '#ff0000']]);
    expect(chat.messages()).toEqual([]);
  });

  it('uses the roles of the commands, and answers a refusal only once in a while', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await open({ allowedRoles: [UserRole.SUBSCRIPTOR] });
    await say('!join', CHAT_USERS.viewer);
    await say('!join', CHAT_USERS.vip);
    expect(chat.messages()).toHaveLength(1);
    vi.setSystemTime(Date.now() + 10_000);
    await say('!join', CHAT_USERS.viewer);
    expect(chat.messages()).toHaveLength(2);
    await say('!join', CHAT_USERS.subscriber);
    await say('!join', CHAT_USERS.broadcaster);
    await expect(giveaways.countPeople(await current())).resolves.toBe(2);
  });

  it('stops while the sign-up is closed, and people can be removed until the fight', async () => {
    await open();
    await join(2);
    await giveaways.setOpen(OWNER_USER_ID, false);
    await expect(say('!join')).resolves.toBe(true);
    await expect(giveaways.countPeople(await current())).resolves.toBe(2);
    await giveaways.setOpen(OWNER_USER_ID, true);
    await say('!join');
    const [last] = await giveaways.getLastPeople(await current(), 1);
    await giveaways.removePerson(OWNER_USER_ID, last.id);
    await expect(giveaways.removePerson(OWNER_USER_ID, last.id)).rejects.toThrow('That person is no longer in the giveaway.');
    await giveaways.fight(OWNER_USER_ID);
    await expect(giveaways.setOpen(OWNER_USER_ID, true)).rejects.toThrow('The giveaway already moved on.');
  });
});

describe('the fight', () => {
  it('lasts what was chosen, and a rematch a minute', async () => {
    await open({ durationSeconds: 300 });
    await join(3);
    await giveaways.fight(OWNER_USER_ID);
    await expect(pass(299)).resolves.toBe(false);
    await expect(pass(1)).resolves.toBe(true);
    await expect(current()).resolves.toMatchObject({ phase: 'cry', fightSeconds: 300 });
    await giveaways.decide(OWNER_USER_ID, false);
    await giveaways.fight(OWNER_USER_ID);
    await expect(current()).resolves.toMatchObject({ phase: 'fight', fightSeconds: 60, durationSeconds: 300 });
  });

  it('needs somebody, draws them all, and waits for the battle cry of the last one', async () => {
    await open();
    await expect(giveaways.fight(OWNER_USER_ID)).rejects.toThrow('A giveaway needs at least 2 people.');
    await join(1);
    await expect(giveaways.fight(OWNER_USER_ID)).rejects.toThrow('A giveaway needs at least 2 people.');
    await join(10);
    await giveaways.fight(OWNER_USER_ID);
    const fight = await current();
    expect(fight).toMatchObject({ phase: 'fight', round: 1, finalist: { name: 'User0' } });
    const fighters = await giveaways.getFighters(fight, 500);
    expect(fighters[0].name).toBe('User0');
    expect(new Set(fighters.map(({ name }) => name)).size).toBe(10);
    await expect(pass(fight.fightSeconds - 1)).resolves.toBe(false);
    await expect(pass(1)).resolves.toBe(true);
    await expect(current()).resolves.toMatchObject({ phase: 'cry' });

    await expect(say('not me', CHAT_USERS.viewer)).resolves.toBe(false);
    await expect(say(`  for   the ${'x'.repeat(300)}`, chatUser({ id: '90', username: 'user0' }))).resolves.toBe(true);
    const won = await current();
    expect(won.phase).toBe('won');
    expect(won.cry).toMatch(/^for the x+$/);
    expect(won.cry).toHaveLength(200);
    await giveaways.finish(OWNER_USER_ID);
    await expect(giveaways.getPast(OWNER_USER_ID)).resolves.toMatchObject([{ prize: 'a keyboard', winner: 'User0', people: 10 }]);
    await expect(giveaways.getLastSettings(OWNER_USER_ID)).resolves.toMatchObject({ command: 'join', crySeconds: 45 });
  });

  it('gives every person the same chance', async () => {
    const { createGiveawayService } = await import('@runge-bot/core/useCases/giveaways');
    const service = createGiveawayService(getBootedRepos());
    await service.open(OWNER_USER_ID, settings({ crySeconds: 0 }));
    for (let i = 0; i < 4; i += 1) await service.join(OWNER_USER_ID, person(i));
    const wins = new Map<string, number>();
    const id = (await current()).id;
    for (let i = 0; i < 800; i += 1) {
      await service.fight(OWNER_USER_ID);
      const name = (await current()).finalist!.name;
      wins.set(name, (wins.get(name) ?? 0) + 1);
      await getBootedRepos().giveaways.setPhase(id, ['fight'], 'open', 0);
    }
    // 200 each: this far away happens once in millions of runs.
    expect([...wins.values()].sort()).toHaveLength(4);
    for (const times of wins.values()) expect(Math.abs(times - 200)).toBeLessThan(65);
  });

  it('is won by the boss when nobody writes, and the rematch goes without them', async () => {
    await open();
    await join(3);
    await fightUntilCry();
    await expect(pass(45)).resolves.toBe(false);
    await expect(pass(1)).resolves.toBe(true);
    await expect(current()).resolves.toMatchObject({ phase: 'lost', finalist: { name: 'User0' } });
    await expect(say('late', chatUser({ id: '90' }))).resolves.toBe(false);
    await giveaways.fight(OWNER_USER_ID);
    const rematch = await current();
    expect(rematch).toMatchObject({ phase: 'fight', round: 2, fallen: { name: 'User0' }, finalist: { name: 'User1' } });
    await expect(giveaways.getFighters(rematch, 10)).resolves.toHaveLength(2);
    // Until nobody is left.
    for (const next of ['User1', 'User2']) {
      await pass((await current()).fightSeconds);
      await giveaways.decide(OWNER_USER_ID, false);
      await expect(current()).resolves.toMatchObject({ phase: 'lost', finalist: { name: next } });
      if (next === 'User1') {
        await giveaways.fight(OWNER_USER_ID);
        // Alone: no minute of fighting, only the scene before writing.
        await expect(current()).resolves.toMatchObject({ phase: 'fight', fightSeconds: 11, finalist: { name: 'User2' } });
      }
    }
    await expect(giveaways.fight(OWNER_USER_ID)).rejects.toThrow('Nobody is left for a rematch.');
    await giveaways.finish(OWNER_USER_ID);
    await expect(giveaways.getPast(OWNER_USER_ID)).resolves.toMatchObject([{ winner: null, people: 3 }]);
  });

  it('ends by itself without the battle cry, and the streamer can decide for the finalist', async () => {
    await open({ crySeconds: 0 });
    await join(2);
    await giveaways.fight(OWNER_USER_ID);
    const { fightSeconds } = await current();
    await expect(pass(fightSeconds)).resolves.toBe(false);
    await expect(pass(8)).resolves.toBe(true);
    await expect(current()).resolves.toMatchObject({ phase: 'won', finalist: { name: 'User0' } });
    await giveaways.again(OWNER_USER_ID, 'a mouse');
    await expect(current()).resolves.toMatchObject({ prize: 'a mouse', phase: 'open', command: 'join' });
    await expect(giveaways.countPeople(await current())).resolves.toBe(2);
    await giveaways.cancel(OWNER_USER_ID);
    await open();
    await join(2);
    await fightUntilCry();
    await giveaways.decide(OWNER_USER_ID, true);
    await expect(current()).resolves.toMatchObject({ phase: 'won', cry: null });
  });

  it('gives the time to write again after a restart', async () => {
    await open();
    await join(2);
    await fightUntilCry();
    now += 40_000;
    await giveaways.restartCry(OWNER_USER_ID);
    await expect(pass(20)).resolves.toBe(false);
    await expect(current()).resolves.toMatchObject({ phase: 'cry' });
  });

  it('leaves nobody behind when it is cancelled', async () => {
    await open();
    await join(3);
    await giveaways.cancel(OWNER_USER_ID);
    await expect(query('SELECT id FROM giveaway_entry')).resolves.toEqual([]);
    await expect(giveaways.getPast(OWNER_USER_ID)).resolves.toEqual([]);
  });
});

describe('nobody moves the draw unseen', () => {
  it('forgets one cancelled before the draw, and keeps one cancelled after it', async () => {
    await open();
    await join(3);
    await expect(giveaways.cancel(OWNER_USER_ID)).resolves.toMatchObject({ prize: 'a keyboard' });
    await expect(giveaways.getPast(OWNER_USER_ID)).resolves.toEqual([]);
    await open();
    await join(3);
    await giveaways.fight(OWNER_USER_ID);
    await giveaways.cancel(OWNER_USER_ID);
    await expect(giveaways.getCurrent(OWNER_USER_ID)).resolves.toBeUndefined();
    await expect(giveaways.getPast(OWNER_USER_ID)).resolves.toMatchObject([{ prize: 'a keyboard', winner: null, cancelled: true, people: 3 }]);
  });

  it('does not call cancelled the one the boss won', async () => {
    await open();
    await join(3);
    await fightUntilCry();
    await giveaways.decide(OWNER_USER_ID, false);
    await giveaways.finish(OWNER_USER_ID);
    await expect(giveaways.getPast(OWNER_USER_ID)).resolves.toMatchObject([{ winner: null, cancelled: false }]);
  });

  it('draws once when two people press at the same time', async () => {
    await open();
    await join(5);
    const results = await Promise.allSettled([giveaways.fight(OWNER_USER_ID), giveaways.fight(OWNER_USER_ID)]);
    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    await expect(current()).resolves.toMatchObject({ round: 1, phase: 'fight' });
  });

  it('keeps the victory when the cancel arrives together with the cry', async () => {
    await open();
    await join(2);
    await fightUntilCry();
    const [cry, cancel] = await Promise.allSettled([giveaways.cry(OWNER_USER_ID, 'here'), giveaways.cancel(OWNER_USER_ID)]);
    expect(cry).toMatchObject({ value: true });
    expect(cancel.status).toBe('rejected');
    await expect(current()).resolves.toMatchObject({ phase: 'won', cry: 'here' });
  });

  it('draws among everybody who is in when the fight begins', async () => {
    await open();
    await join(2);
    await Promise.all([
      giveaways.fight(OWNER_USER_ID),
      giveaways.join(OWNER_USER_ID, { twitchId: '999', name: 'Late', color: null }).then(async (joined) => {
        const giveaway = await current();
        const fighters = await giveaways.getFighters(giveaway, 100);
        expect(fighters.some(({ twitchId }) => twitchId === '999')).toBe(joined);
      }),
    ]);
  });

  it('removes nobody once the fight began', async () => {
    await open();
    await join(3);
    const [person] = await giveaways.getLastPeople(await current(), 1);
    const repo = getBootedRepos().giveaways;
    const { id } = await current();
    await giveaways.fight(OWNER_USER_ID);
    await expect(repo.removePerson(id, person.id)).resolves.toBeUndefined();
    await expect(giveaways.countPeople(await current())).resolves.toBe(3);
  });
});

it('says each phase in the language of the giveaway', async () => {
  await open({ language: 'es', prize: 'un teclado', allowedRoles: [UserRole.SUBSCRIPTOR, UserRole.VIP] });
  expect(describePhase(await current())).toBe('🎁 ¡Sorteo de un teclado! Escribe !join para participar (solo suscriptores y VIP).');
  await join(2);
  await fightUntilCry();
  expect(describePhase(await current())).toBe('📣 @User0, ¡eres el último en pie! Escribe lo que quieras en el chat en 45 segundos para ganar.');
  await giveaways.decide(OWNER_USER_ID, false);
  expect(describePhase(await current())).toBe('💀 @User0 no escribió a tiempo. Gana la calamidad.');
  await giveaways.fight(OWNER_USER_ID);
  expect(describePhase(await current())).toContain('El sacrificio de User0 no fue en vano');
  await giveaways.cancel(OWNER_USER_ID);
  await open();
  expect(describePhase(await current())).toBe('🎁 Giveaway: a keyboard! Type !join to join.');
  await giveaways.cancel(OWNER_USER_ID);
  await open({ allowedRoles: [] });
  expect(describePhase(await current())).toBe('🎁 Giveaway: a keyboard! Type !join to join (the streamer only).');
});
