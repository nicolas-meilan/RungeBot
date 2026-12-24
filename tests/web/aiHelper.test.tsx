import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AiHelperConversation, AiHelperMessage } from '@runge-bot/contracts/aiHelper';
import type { ChannelSettings } from '@runge-bot/contracts/channels';
import { POSITION_KEY } from '../../apps/web/src/aiHelper/useLauncher';
import i18n from '../../apps/web/src/i18n';
import { DEFAULT_SETTINGS, mockSession, mockStatus, network, renderApp } from './helpers';

const OWN = '00000000-0000-4000-8000-000000000001';
const FRIEND = '00000000-0000-4000-8000-000000000007';
const API = `/api/channels/${OWN}/ai-helper`;
const OPEN = 'Ask the AI for help';
const PLACEHOLDER = 'Ask for something for your channel…';

const message = (id: string, role: AiHelperMessage['role'], text: string, extra: Partial<AiHelperMessage> = {}): AiHelperMessage => ({
  id, role, text, results: [], confirmations: [], ...extra,
});

const mockChannel = (settings: Partial<ChannelSettings> = {}) => network.use(
  http.get('/api/channels/:channelId/settings', () => HttpResponse.json({
    settings: { ...DEFAULT_SETTINGS, aiUrl: 'http://localhost:1234/v1', ...settings }, stored: {}, aiApiKey: false,
  })),
  http.get('/api/channels/:channelId/commands', () => HttpResponse.json([])),
);

/** The helper's API over a conversation: each write answers what `answer` leaves in it. */
const mockHelper = (answer: (write: { path: string; body?: unknown }, conversation: AiHelperMessage[]) => AiHelperMessage[], initial: AiHelperMessage[] = []) => {
  let messages = initial;
  const received: { path: string; body?: unknown }[] = [];
  const write = (path: string, body?: unknown) => {
    received.push({ path, body });
    messages = answer({ path, body }, messages);
    return HttpResponse.json({ messages } satisfies AiHelperConversation);
  };
  network.use(
    http.get(API, () => HttpResponse.json({ messages })),
    http.post(`${API}/messages`, async ({ request }) => write('messages', await request.json())),
    http.post(`${API}/confirmations/:id`, async ({ request, params }) => write(`confirmations/${String(params.id)}`, await request.json())),
    http.delete(API, () => write('clear')),
  );
  return received;
};

const openChat = async () => {
  await userEvent.click(await screen.findByRole('button', { name: OPEN }));
  return screen.findByRole('dialog', { name: 'RungeBot assistant' });
};

beforeEach(() => {
  mockSession();
  mockStatus();
});

describe('the AI helper button', () => {
  it.each([
    ['the channel has no AI server', { aiUrl: '' }, OWN],
    ['the helper is off', { aiHelperEnabled: false }, OWN],
    ['the person moderates the channel', {}, FRIEND],
  ])('is not there when %s', async (_case, settings, channelId) => {
    mockChannel(settings);
    const { queryClient } = renderApp(`/channels/${channelId}/commands`);
    await screen.findByRole('heading', { level: 1, name: 'Commands' });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(screen.queryByRole('button', { name: OPEN })).toBeNull();
  });

  it('opens the chat and Escape closes it, keeping what was being written', async () => {
    mockChannel();
    mockHelper((_write, conversation) => conversation);
    renderApp(`/channels/${OWN}/commands`);
    const chat = await openChat();
    const input = within(chat).getByRole('textbox', { name: PLACEHOLDER });
    expect(document.activeElement).toBe(input);
    await userEvent.type(input, 'A dice{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: OPEN }));
    expect((within(await openChat()).getByRole('textbox', { name: PLACEHOLDER }) as HTMLTextAreaElement).value).toBe('A dice');
  });

  /** Presses the button, moves the pointer by that much, and lets go: the browser sends a click after it. */
  const drag = (button: HTMLElement, x: number, y: number) => {
    fireEvent.pointerDown(button, { button: 0, pointerId: 1, clientX: 900, clientY: 700 });
    fireEvent.pointerMove(button, { pointerId: 1, clientX: 900 + x, clientY: 700 + y });
    fireEvent.pointerUp(button, { pointerId: 1, clientX: 900 + x, clientY: 700 + y });
    fireEvent.click(button, { detail: 1 });
  };
  const placeOf = ({ style }: HTMLElement) => [style.left, style.top].map((value) => parseInt(value, 10));

  it('moves by dragging without opening the chat, which then opens to the side with room, and stays there', async () => {
    mockChannel();
    mockHelper((_write, conversation) => conversation);
    const first = renderApp(`/channels/${OWN}/commands`);
    const button = await screen.findByRole('button', { name: OPEN });
    const [left, top] = placeOf(button);
    drag(button, 3, 0);
    expect(placeOf(button)).toEqual([left, top]);
    expect(await screen.findByRole('dialog', { name: 'RungeBot assistant' })).toBeTruthy();
    await userEvent.keyboard('{Escape}');

    drag(button, -5000, -5000);
    expect(placeOf(button)).toEqual([26, 26]);
    await new Promise((resolve) => { setTimeout(resolve, 300); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(placeOf(await openChat())).toEqual([26, 96]);

    first.unmount();
    renderApp(`/channels/${OWN}/commands`);
    expect(placeOf(await screen.findByRole('button', { name: OPEN }))).toEqual([26, 26]);
  });

  it('stays next to the open chat, which follows it, and closes it', async () => {
    mockChannel();
    mockHelper((_write, conversation) => conversation);
    renderApp(`/channels/${OWN}/commands`);
    const button = await screen.findByRole('button', { name: OPEN });
    const chat = await openChat();
    await userEvent.type(within(chat).getByRole('textbox', { name: PLACEHOLDER }), 'A dice');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.classList.contains('hidden')).toBe(false);
    const before = placeOf(chat);

    drag(button, -5000, 0);
    expect(placeOf(chat)[0]).toBeLessThan(before[0]!);
    expect((within(chat).getByRole('textbox', { name: PLACEHOLDER }) as HTMLTextAreaElement).value).toBe('A dice');
    await userEvent.click(button);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button.getAttribute('aria-expanded')).toBe('false');
  });

  it('goes back to its corner with a double click, without opening the chat', async () => {
    localStorage.setItem(POSITION_KEY, JSON.stringify({ x: 0, y: 0 }));
    mockChannel();
    renderApp(`/channels/${OWN}/commands`);
    const button = await screen.findByRole('button', { name: OPEN });
    expect(placeOf(button)).toEqual([26, 26]);
    await userEvent.dblClick(button);
    expect(placeOf(button)).toEqual([window.innerWidth - 26 - 58, window.innerHeight - 26 - 58]);
    await new Promise((resolve) => { setTimeout(resolve, 300); });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem(POSITION_KEY)).toBeNull();
  });

  it('moves with the arrows', async () => {
    mockChannel();
    renderApp(`/channels/${OWN}/commands`);
    const button = await screen.findByRole('button', { name: OPEN });
    const [left, top] = placeOf(button);
    button.focus();
    await userEvent.keyboard('{ArrowLeft}{ArrowUp}{ArrowUp}');
    expect(placeOf(button)).toEqual([left! - 24, top! - 48]);
  });

  it('ignores a stored position it cannot read', async () => {
    localStorage.setItem(POSITION_KEY, '{"x":"left"}');
    mockChannel();
    renderApp(`/channels/${OWN}/commands`);
    expect(placeOf(await screen.findByRole('button', { name: OPEN }))).toEqual([window.innerWidth - 84, window.innerHeight - 84]);
  });
});

describe('the AI helper chat', () => {
  beforeEach(() => mockChannel());

  it('sends a message and links to what was created', async () => {
    const received = mockHelper(({ body }, conversation) => [
      ...conversation,
      message('1', 'user', (body as { text: string }).text),
      message('2', 'assistant', 'Done.', {
        results: [
          { kind: 'command', name: 'dice', action: 'created' },
          { kind: 'event', name: 'onraid', source: 'eventsub', action: 'updated' },
          { kind: 'reaction', name: 'good night', action: 'created' },
          { kind: 'timer', name: 'dice reminder', action: 'created' },
          { kind: 'list', name: 'queue', action: 'created' },
          { kind: 'alert', name: 'dice', source: 'command', action: 'created' },
          { kind: 'command', name: 'old', action: 'removed' },
        ],
      }),
    ]);
    renderApp(`/channels/${OWN}/commands`);
    const chat = await openChat();
    await userEvent.type(within(chat).getByRole('textbox', { name: PLACEHOLDER }), 'Create a dice{Enter}');
    expect(await within(chat).findByText('Done.')).toBeTruthy();
    expect(received).toEqual([{ path: 'messages', body: { text: 'Create a dice' } }]);
    expect(within(chat).getAllByText('Create a dice')).toHaveLength(1);
    expect((within(chat).getByRole('textbox', { name: PLACEHOLDER }) as HTMLTextAreaElement).value).toBe('');
    expect(within(chat).getByText('Command created')).toBeTruthy();
    expect(within(chat).getByText('Command deleted')).toBeTruthy();
    expect(within(chat).getByText('Reaction created')).toBeTruthy();
    expect(within(chat).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      `/channels/${OWN}/commands/dice`,
      `/channels/${OWN}/events/eventsub/onraid`,
      `/channels/${OWN}/reactions?search=good+night`,
      `/channels/${OWN}/timers/dice%20reminder`,
      `/channels/${OWN}/lists/queue`,
      `/channels/${OWN}/overlay?trigger=command%3Adice`,
    ]);
  });

  it('asks with a suggestion, in the language of the panel', async () => {
    await i18n.changeLanguage('es');
    const received = mockHelper(({ body }, conversation) => [...conversation, message('1', 'user', (body as { text: string }).text)]);
    renderApp(`/channels/${OWN}/commands`);
    await userEvent.click(await screen.findByRole('button', { name: 'Pedir ayuda a la IA' }));
    await userEvent.click(await screen.findByRole('button', { name: '¿Cómo armo un sorteo?' }));
    await waitFor(() => expect(received).toEqual([{ path: 'messages', body: { text: '¿Cómo armo un sorteo?' } }]));
  });

  it('waits for the person before a change that deletes', async () => {
    const asked = (status: 'pending' | 'accepted') => message('1', 'assistant', '', {
      confirmations: [{ id: 'c1', kind: 'command', name: 'socials', change: 'remove', status }],
    });
    const received = mockHelper(() => [
      asked('accepted'),
      message('2', 'assistant', '', { results: [{ kind: 'command', name: 'socials', action: 'removed' }] }),
    ], [asked('pending')]);
    renderApp(`/channels/${OWN}/commands`);
    await openChat();
    const card = await screen.findByRole('group', { name: 'Delete the command !socials?' });
    expect(within(card).getByRole('button', { name: 'Cancel' }).hasAttribute('disabled')).toBe(false);
    await userEvent.click(within(card).getByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Accepted')).toBeTruthy();
    expect(received).toEqual([{ path: 'confirmations/c1', body: { accept: true } }]);
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  it('shows the request a new command would send, and cancels it', async () => {
    const asked = (status: 'pending' | 'cancelled') => message('1', 'assistant', '', {
      confirmations: [{ id: 'c1', kind: 'command', name: 'joke', change: 'create', detail: 'GET https://jokes.example/one', status, also: [{ kind: 'alert', name: 'joke', source: 'command' }, { kind: 'timer', name: 'jokes' }] }],
    });
    const received = mockHelper(() => [asked('cancelled')], [asked('pending')]);
    renderApp(`/channels/${OWN}/commands`);
    await openChat();
    expect(await screen.findByText('GET https://jokes.example/one')).toBeTruthy();
    expect(screen.getByText(/^It also creates .*!joke and .*jokes\.$/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Cancelled')).toBeTruthy();
    expect(received).toEqual([{ path: 'confirmations/c1', body: { accept: false } }]);
  });

  it('shows the Markdown of the AI, and nothing of what the person writes as such', async () => {
    mockChannel();
    mockHelper(() => [], [
      message('1', 'user', 'A **list**'),
      message('2', 'assistant', [
        'Done. I created **jugadores2** and *two* commands:', '',
        '* **!unirme2** – adds `{USER.displayName}`', '', '* !salirse2', '  - of user_name_x', '',
        '1. First', '2. Second', '',
        '| Name | Uses |', '|---|---|', '| dice | 3 * 4 * 5 |', '',
        '```', '**as it is**', '```',
        '[guide](https://rungebot.app) [bad](javascript:alert(1)) <img src=x>',
      ].join('\n')),
    ]);
    renderApp(`/channels/${OWN}/commands`);
    const chat = await openChat();
    expect((await within(chat).findByText('jugadores2')).tagName).toBe('STRONG');
    expect(within(chat).getByText('two').tagName).toBe('EM');
    expect(within(chat).getByText('{USER.displayName}').tagName).toBe('CODE');
    expect(within(chat).getByText('A **list**')).toBeTruthy();
    const [bullets, numbers] = within(chat).getAllByRole('list');
    expect(within(bullets!).getAllByRole('listitem').map(({ textContent }) => textContent)).toEqual(['!unirme2 – adds {USER.displayName}', '!salirse2', 'of user_name_x']);
    expect(within(numbers!).getAllByRole('listitem')).toHaveLength(2);
    expect(within(chat).getByRole('cell', { name: '3 * 4 * 5' })).toBeTruthy();
    expect(within(chat).getByText('**as it is**').tagName).toBe('PRE');
    expect(within(chat).getByRole('link', { name: 'guide' }).getAttribute('href')).toBe('https://rungebot.app');
    expect(within(chat).queryByRole('link', { name: 'bad' })).toBeNull();
    expect(within(chat).getByText(/<img src=x>/)).toBeTruthy();
  });

  it('says why the AI did not answer', async () => {
    mockHelper(() => [], [message('1', 'user', 'Hi'), message('2', 'assistant', '', { error: 'rate-limit' })]);
    renderApp(`/channels/${OWN}/commands`);
    await openChat();
    expect((await screen.findByRole('alert')).textContent).toContain('Wait a minute and try again.');
  });

  it('gives back a message the server did not take', async () => {
    mockHelper(() => []);
    network.use(http.post(`${API}/messages`, () => HttpResponse.json({ statusCode: 400, message: 'The AI helper is still answering.' }, { status: 400 })));
    renderApp(`/channels/${OWN}/commands`);
    const chat = await openChat();
    const input = within(chat).getByRole('textbox', { name: PLACEHOLDER });
    await userEvent.type(input, 'Create a dice{Enter}');
    expect((await within(chat).findByRole('alert')).textContent).toContain('The AI helper is still answering.');
    expect((input as HTMLTextAreaElement).value).toBe('Create a dice');
  });

  it('starts a new conversation', async () => {
    const received = mockHelper(() => [], [message('1', 'user', 'Hi'), message('2', 'assistant', 'Hello')]);
    renderApp(`/channels/${OWN}/commands`);
    await openChat();
    expect(await screen.findByText('Hello')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'New conversation' }));
    expect(await screen.findByText(/Tell me what you want to build/)).toBeTruthy();
    expect(screen.queryByText('Hello')).toBeNull();
    expect(received).toEqual([{ path: 'clear', body: undefined }]);
  });

  it('takes an alert to its trigger in the overlay editor', async () => {
    mockHelper(() => [], [message('1', 'assistant', 'Done.', { results: [{ kind: 'alert', name: 'dice', source: 'command', action: 'created' }] })]);
    network.use(
      http.get(`/api/channels/${OWN}/overlay`, () => HttpResponse.json({ url: 'http://localhost:3000/overlay/token' })),
      http.get(`/api/channels/${OWN}/overlay/settings`, () => HttpResponse.json({ width: 1920, height: 1080 })),
      http.get(`/api/channels/${OWN}/overlay/assets`, () => HttpResponse.json([])),
      http.get(`/api/channels/${OWN}/overlay/catalog`, () => HttpResponse.json([
        { key: 'command:3', trigger: { sourceType: 'command', commandId: 3 }, label: 'hello', aliases: ['hello'] },
        { key: 'command:4', trigger: { sourceType: 'command', commandId: 4 }, label: 'roll', aliases: ['roll', 'dice'] },
      ])),
    );
    const { history } = renderApp(`/channels/${OWN}/commands`);
    await openChat();
    await userEvent.click(await screen.findByRole('link', { name: 'Open alert' }));
    const list = await screen.findByTestId('overlay-trigger-column');
    await waitFor(() => expect(list.querySelector('[aria-pressed="true"], [aria-current="true"], [aria-selected="true"]')?.textContent).toContain('roll'));
    expect(history.location.href).toBe(`/channels/${OWN}/overlay`);
  });

  it('sends the presets that may be what is asked, and asks before using one in doubt', async () => {
    const received = mockHelper(({ body }, conversation) => [
      ...conversation,
      message('1', 'user', (body as { text: string }).text),
      message('2', 'assistant', 'A command.', { confirmations: [{ id: 'a', kind: 'command', name: 'title', change: 'create', readyMade: true, status: 'pending' }] }),
    ]);
    renderApp(`/channels/${OWN}/commands`);
    const chat = await openChat();
    const input = within(chat).getByRole('textbox', { name: PLACEHOLDER });
    await userEvent.type(input, 'A command to change the stream title{Enter}');
    expect(await within(chat).findByText(/ready-made, tested Twitch command/)).toBeTruthy();
    expect((received[0]!.body as { presets: { id: string }[] }).presets[0]).toMatchObject({ id: 'title', whole: true, saved: false, command: { aliases: ['title'] } });

    await userEvent.type(input, 'A command that says hi{Enter}');
    await waitFor(() => expect(received).toHaveLength(2));
    expect(received[1]!.body).toEqual({ text: 'A command that says hi' });

    network.use(http.get('/api/channels/:id/overlay/settings', () => HttpResponse.json({ width: 1920, height: 1080 })));
    await userEvent.type(input, 'Thank the follows with an alert{Enter}');
    await waitFor(() => expect(received).toHaveLength(3));
    expect((received[2]!.body as { readyMade: unknown[] }).readyMade).toMatchObject([{ event: 'onfollow', action: 'Thanks for the follow, {DATA.user_name}! 💜', alert: { queued: true } }]);
  });
});
