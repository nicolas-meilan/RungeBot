import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Battle, Giveaway, GiveawayState } from '@runge-bot/contracts/giveaway';
import { chooseOption, findToast, mockSession, mockStatus, network, renderApp } from './helpers';

const CHANNEL = '00000000-0000-4000-8000-000000000001';

const GUIDE_DONE = `runge_bot_manual_giveaways_created:${CHANNEL}`;

const battle = (id: string, es: string, en: string): Battle => ({
  id, name: { es, en }, fighters: { es: 'Soldados', en: 'Soldiers' }, url: `https://rungebot.app/giveaways/${id}/`, thumbnail: `https://rungebot.app/giveaways/${id}/thumbnail.webp`,
});
const BATTLES = [battle('dragon', 'Dragón', 'Dragon'), battle('kraken', 'Kraken', 'Kraken')];

const person = (id: number, name: string) => ({ id, name, color: null, avatar: null });
const giveaway = (changes: Partial<Giveaway> = {}): Giveaway => ({
  id: 1, prize: 'Keyboard', command: 'join', allowedRoles: ['BASIC'], language: 'en', battleId: 'dragon', crySeconds: 45, durationSeconds: 60, phase: 'open', count: 2,
  people: [person(2, 'Beto'), person(1, 'Ana')], finalist: null, cry: null, secondsLeft: null,
  stage: { round: '1-0', url: BATTLES[0]!.url, lang: 'en', phase: 'lobby', title: 'Keyboard', command: '!join', count: 2, players: [], seconds: 0, cry: 45, elapsed: 0 },
  ...changes,
});
const state = (changes: Partial<GiveawayState> = {}): GiveawayState => ({ current: null, past: [], last: null, overlayConnected: true, ...changes });

const mockGiveaways = (initial: GiveawayState, { fail, failed = false }: { fail?: string; failed?: boolean } = {}) => {
  const writes: { method: string; path: string; body: unknown }[] = [];
  network.use(
    http.get('/api/channels/:id/overlay', () => HttpResponse.json({ url: 'http://localhost:6789/overlay/token' })),
    http.get('/api/channels/:id/overlay/connections', () => HttpResponse.json({ alerts: initial.overlayConnected, music: null, used: false })),
    http.get('/api/channels/:id/giveaways', () => HttpResponse.json(initial)),
    http.get('/api/channels/:id/giveaways/battles', () => HttpResponse.json({ battles: failed ? [] : BATTLES, failed })),
    http.all(/\/giveaways(?:\/.*)?$/, async ({ request }) => {
      if (request.method === 'GET') return undefined;
      const text = await request.text();
      writes.push({ method: request.method, path: new URL(request.url).pathname.split('/giveaways')[1]!, body: text ? JSON.parse(text) : undefined });
      return fail ? HttpResponse.json({ statusCode: 400, message: fail }, { status: 400 }) : new HttpResponse(null, { status: 204 });
    }),
  );
  return writes;
};
const openPage = async () => {
  renderApp(`/channels/${CHANNEL}/giveaways`);
  await screen.findByRole('heading', { level: 1, name: 'Giveaways' });
};

beforeEach(() => {
  localStorage.setItem(GUIDE_DONE, '1');
  mockSession();
  mockStatus();
});

describe('a new giveaway', () => {
  it('opens the sign-up with the battle, the command, the roles, and the battle cry', async () => {
    const writes = mockGiveaways(state());
    await openPage();
    await userEvent.click(await screen.findByRole('radio', { name: /Kraken/ }));
    expect(screen.getByTitle('Preview of the battle').getAttribute('src')).toBe('https://rungebot.app/giveaways/kraken/?demo=24&lang=en&volume=0&fps=20');
    await userEvent.type(screen.getByLabelText('What are you giving away?'), 'Keyboard');
    expect(screen.getByLabelText('Command to join')).toHaveProperty('value', '!join');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Subscribers' }));
    await chooseOption('Time to write', '60 seconds');
    await userEvent.click(screen.getByRole('button', { name: 'Open the sign-up' }));
    await waitFor(() => expect(writes).toEqual([{
      method: 'POST', path: '', body: { prize: 'Keyboard', command: '!join', allowedRoles: ['SUBSCRIPTOR'], language: 'en', battleId: 'kraken', crySeconds: 60, durationSeconds: 60 },
    }]));
  });

  it('starts with the settings of the last one, and the battle cry is optional', async () => {
    const writes = mockGiveaways(state({ last: { command: 'enter', allowedRoles: ['VIP'], language: 'es', battleId: 'kraken', crySeconds: 30, durationSeconds: 300 } }));
    await openPage();
    expect((await screen.findByRole('radio', { name: /Kraken/ })).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByLabelText('Command to join')).toHaveProperty('value', '!enter');
    await userEvent.type(screen.getByLabelText('What are you giving away?'), 'Mouse');
    await userEvent.click(screen.getByRole('switch', { name: 'Battle cry' }));
    expect(screen.queryByRole('combobox', { name: 'Time to write' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Open the sign-up' }));
    await waitFor(() => expect(writes[0]?.body).toMatchObject({ allowedRoles: ['VIP'], language: 'es', crySeconds: 0, durationSeconds: 300 }));
  });

  it('goes through the battles with the arrows and the keyboard, around the ends', async () => {
    mockGiveaways(state());
    await openPage();
    const chosen = () => screen.getAllByRole('radio', { checked: true }).map((option) => option.textContent);
    expect(await screen.findByRole('radio', { name: /Dragon/ })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Next battle' }));
    expect(chosen()).toEqual(['KrakenSoldiers']);
    await userEvent.click(screen.getByRole('button', { name: 'Next battle' }));
    expect(chosen()).toEqual(['DragonSoldiers']);
    await userEvent.click(screen.getByRole('button', { name: 'Previous battle' }));
    expect(chosen()).toEqual(['KrakenSoldiers']);
    screen.getByRole('radio', { name: /Kraken/ }).focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(chosen()).toEqual(['DragonSoldiers']);
    expect(document.activeElement).toBe(screen.getByRole('radio', { name: /Dragon/ }));
  });

  it('takes the battle out of the page while the window is hidden or not in use', async () => {
    mockGiveaways(state());
    await openPage();
    expect(await screen.findByTitle('Preview of the battle')).toBeTruthy();
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.queryByTitle('Preview of the battle')).toBeNull();
    hidden.mockRestore();
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.getByTitle('Preview of the battle')).toBeTruthy();
    const focused = vi.spyOn(document, 'hasFocus').mockReturnValue(false);
    fireEvent.blur(window);
    expect(screen.queryByTitle('Preview of the battle')).toBeNull();
    focused.mockRestore();
    fireEvent.focus(window);
    expect(screen.getByTitle('Preview of the battle')).toBeTruthy();
  });

  it('says beside the command that its name is taken, until it is changed', async () => {
    mockGiveaways(state(), { fail: '!hola is already a command of the channel. Use another name to join.' });
    await openPage();
    await userEvent.type(await screen.findByLabelText('What are you giving away?'), 'Mouse');
    const command = screen.getByLabelText('Command to join');
    await userEvent.clear(command);
    await userEvent.type(command, '!hola');
    await userEvent.click(screen.getByRole('button', { name: 'Open the sign-up' }));
    expect((await screen.findByRole('alert')).textContent).toContain('You already have a command called !hola. Choose another name to join.');
    expect(command.getAttribute('aria-invalid')).toBe('true');
    await userEvent.type(command, '2');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('can be done only in the chat when the battles do not load', async () => {
    const writes = mockGiveaways(state(), { failed: true });
    await openPage();
    expect((await screen.findByRole('alert')).textContent).toContain('The battles could not be loaded.');
    await userEvent.type(screen.getByLabelText('What are you giving away?'), 'Mouse');
    await userEvent.click(screen.getByRole('button', { name: 'Open the sign-up' }));
    await waitFor(() => expect(writes[0]?.body).toMatchObject({ battleId: null }));
  });

  it('tests the battle in the overlay only when one is open, and lists the previous ones', async () => {
    const writes = mockGiveaways(state({ past: [{ id: 1, prize: 'Mug', winner: 'Ana', cancelled: false, people: 1, endedAt: 0 }, { id: 2, prize: 'Cap', winner: null, cancelled: false, people: 9, endedAt: 0 }, { id: 3, prize: 'Hat', winner: null, cancelled: true, people: 4, endedAt: 0 }] }));
    await openPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Try it in the overlay' }));
    await findToast('The test is in your overlay.');
    expect(writes).toEqual([{ method: 'POST', path: '/test', body: { battleId: 'dragon', language: 'en' } }]);
    const past = within(screen.getByRole('region', { name: 'Previous giveaways' })).getAllByRole('listitem');
    expect(past[0]?.textContent).toMatch(/Mug.*Ana.*1 person/);
    expect(past[1]?.textContent).toMatch(/Cap.*No winner.*9 people/);
    expect(past[2]?.textContent).toMatch(/Hat.*Cancelled.*4 people/);
  });
});

describe('the guide of the page', () => {
  it('starts by itself the first time, explains each part, and comes back with its button', async () => {
    localStorage.removeItem(GUIDE_DONE);
    mockGiveaways(state());
    await openPage();
    for (const title of ['Choose the battle', 'It shows in your overlay', 'Try it before you start', 'What are you giving away?', 'The command to join', 'Who can join', 'Is the winner there?', 'Open the sign-up']) {
      const step = within(await screen.findByRole('dialog', { name: title }));
      await userEvent.click(step.getByRole('button', { name: title === 'Open the sign-up' ? 'Finish guide' : 'Next' }));
    }
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem(GUIDE_DONE)).toBe('1');
    await userEvent.click(screen.getByRole('button', { name: 'Need a hand?' }));
    expect(await screen.findByRole('dialog', { name: 'Choose the battle' })).toBeTruthy();
  });

  it('does not start for who already did giveaways, nor while one goes on', async () => {
    localStorage.removeItem(GUIDE_DONE);
    mockGiveaways(state({ current: giveaway() }));
    await openPage();
    await screen.findByText('2 people joined');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Need a hand?' })).toBeNull();
  });
});

describe('the giveaway that goes on', () => {
  it('shows who joined, removes somebody, closes, and starts the fight', async () => {
    const writes = mockGiveaways(state({ current: giveaway() }));
    await openPage();
    expect(await screen.findByText('2 people joined')).toBeTruthy();
    // The overlay draws the battle: here only its picture, never a second battle.
    expect(screen.getByText('The giveaway is showing on your stream')).toBeTruthy();
    expect(document.querySelector('iframe')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Remove Ana' }));
    await userEvent.click(screen.getByRole('button', { name: 'Close the sign-up' }));
    await userEvent.click(screen.getByRole('button', { name: 'Fight!' }));
    await waitFor(() => expect(writes).toEqual([
      { method: 'DELETE', path: '/current/people/1', body: undefined },
      { method: 'POST', path: '/current', body: { action: 'close' } },
      { method: 'POST', path: '/current', body: { action: 'fight' } },
    ]));
    // The page shows it: nothing says that it went well.
    expect(document.querySelector('[data-tone]')).toBeNull();
  });

  it('says where the fight is seen, or that nobody sees it without an overlay', async () => {
    mockGiveaways(state({ current: giveaway({ phase: 'fight' }) }));
    await openPage();
    expect(await screen.findByText('The fight is showing on your stream')).toBeTruthy();
    cleanup();
    mockGiveaways(state({ current: giveaway({ phase: 'fight' }), overlayConnected: false }));
    await openPage();
    expect(await screen.findByText('Your overlay is not open, so nobody sees it')).toBeTruthy();
  });

  it('cannot fight without people, and asks before it cancels', async () => {
    const writes = mockGiveaways(state({ current: giveaway({ count: 0, people: [] }) }));
    await openPage();
    expect(await screen.findByRole('button', { name: 'Fight!' })).toHaveProperty('disabled', true);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel the giveaway' }));
    expect(writes).toEqual([]);
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(writes[0]?.body).toEqual({ action: 'cancel' }));
  });

  it('waits for the finalist, and the streamer can decide', async () => {
    const writes = mockGiveaways(state({ current: giveaway({ phase: 'cry', finalist: person(1, 'Ana'), secondsLeft: 40 }) }));
    await openPage();
    expect((await screen.findByRole('timer')).textContent).toMatch(/0:(40|39)/);
    expect(screen.getByText('Alerts wait until the battle ends')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'They are here, give them the win' }));
    await waitFor(() => expect(writes[0]?.body).toEqual({ action: 'win' }));
  });

  it('offers the rematch without the one who did not write, unless nobody else is left', async () => {
    const lost = giveaway({ phase: 'lost', finalist: person(1, 'Ana') });
    const writes = mockGiveaways(state({ current: lost }));
    await openPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Rematch without Ana' }));
    await waitFor(() => expect(writes[0]?.body).toEqual({ action: 'rematch' }));
  });

  it('ends when nobody else is left', async () => {
    mockGiveaways(state({ current: giveaway({ phase: 'lost', finalist: person(1, 'Ana'), count: 1 }) }));
    await openPage();
    expect(await screen.findByRole('button', { name: 'Finish without a winner' })).toHaveProperty('disabled', false);
    expect(screen.queryByRole('button', { name: /Rematch/ })).toBeNull();
  });

  it('shows the winner with their battle cry, and does another with the same people', async () => {
    const writes = mockGiveaways(state({ current: giveaway({ phase: 'won', finalist: person(1, 'Ana'), cry: 'Mine!' }) }));
    await openPage();
    expect(await screen.findByText('Won Keyboard, among 2')).toBeTruthy();
    expect(screen.getByText('«Mine!»')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Another prize for the same people' }));
    await userEvent.type(screen.getByLabelText('What are you giving away?'), 'Mouse');
    await userEvent.click(screen.getByRole('button', { name: 'Open with the same people' }));
    await waitFor(() => expect(writes[0]?.body).toEqual({ action: 'again', prize: 'Mouse' }));
  });
});
