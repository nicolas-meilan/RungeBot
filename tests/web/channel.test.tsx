import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { MAX_ACTIVITY } from '../../apps/web/src/events/panelEvents';
import { chooseOption, mockPanelEvents, mockSession, mockStatus, network, renderApp, SESSION } from './helpers';

const sections = () => within(screen.getByRole('navigation', { name: 'Panel' })).getAllByRole('listitem')
  .map((item) => item.textContent);

const activity = () => within(screen.getByRole('list', { name: 'Live activity' })).getAllByRole('listitem')
  .map((item) => item.textContent);

describe('channel layout', () => {
  it('opens the first channel of the session with its status', async () => {
    mockSession();
    mockStatus({ running: true, online: false, paused: null });
    const { history } = renderApp('/');
    expect(await screen.findByRole('heading', { level: 1, name: 'streamer' })).toBeTruthy();
    expect(history.location.pathname).toBe('/channels/00000000-0000-4000-8000-000000000001');
    expect(await screen.findByText('Bot running')).toBeTruthy();
    expect(screen.getByText('Stream offline')).toBeTruthy();
    const home = screen.getByRole('link', { name: 'Home' });
    expect(home.getAttribute('aria-current')).toBe('page');
    expect(home.className).toContain('bg-accent-soft');
    expect(home.className).toContain('text-accent');
    const ai = screen.getByRole('link', { name: 'Artificial Intelligence' });
    expect(within(ai).getByText('Artificial Intelligence').className).toContain('bg-gradient-to-r');
  });

  it('shows the broadcaster every section and hides the broadcaster-only ones from moderators', async () => {
    mockSession();
    mockStatus();
    renderApp('/channels/00000000-0000-4000-8000-000000000001');
    await screen.findByRole('heading', { level: 1, name: 'streamer' });
    expect(sections()).toEqual([
      'Home', 'Commands', 'Reactions', 'Events', 'Timers', 'Lists',
      'Overlay', 'Artificial Intelligence', 'Bot', 'Variables', 'Settings', 'Export & import',
    ]);

    await chooseOption('Channel', 'friend (moderator)');
    expect(await screen.findByRole('heading', { level: 1, name: 'friend' })).toBeTruthy();
    expect(sections()).toEqual(['Home', 'Commands', 'Reactions', 'Events', 'Timers', 'Lists']);
    expect(screen.getByLabelText('Channel').textContent).toBe('friend (moderator)');
  });

  it('redirects a channel outside the session to the first assigned channel', async () => {
    mockSession();
    const { history } = renderApp('/channels/99');
    expect(await screen.findByRole('heading', { level: 1, name: 'streamer' })).toBeTruthy();
    expect(history.location.pathname).toBe('/channels/00000000-0000-4000-8000-000000000001');
  });

  it('offers the starter pack on an empty channel before the bot is ready', async () => {
    const channel = { ...SESSION.channels[0]!, broadcasterConnected: false, ready: false };
    localStorage.removeItem('runge_bot_starter_pack_prompted:00000000-0000-4000-8000-000000000001');
    mockSession({ ...SESSION, channels: [channel] });
    network.use(
      http.get('/api/channels/:channelId/commands', () => HttpResponse.json([])),
      http.get('/api/channels/:channelId/events', () => HttpResponse.json([])),
      http.get('/api/channels/:channelId/timers', () => HttpResponse.json([])),
      http.get('/api/channels/:channelId/lists', () => HttpResponse.json([])),
    );
    renderApp('/channels/00000000-0000-4000-8000-000000000001');
    expect(await screen.findByRole('dialog')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /Yes|SÃ­/ }));
    expect(await screen.findAllByText(/!followage/)).not.toHaveLength(0);
    expect(screen.getAllByText(/!titulo|!title/)).not.toHaveLength(0);
    expect(screen.getAllByText(/!juego|!game/)).not.toHaveLength(0);
    expect(screen.getAllByText(/!categoria|!category/)).not.toHaveLength(0);
    expect(screen.queryByText(/!hola|!hello/)).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('shows a page for unknown paths', async () => {
    mockSession();
    renderApp('/nothing/here');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeTruthy();
  });
});

describe('send a message', () => {
  it('sends the text as the bot and clears the field', async () => {
    mockSession();
    mockStatus();
    let sent: unknown;
    network.use(http.post('/api/channels/00000000-0000-4000-8000-000000000001/messages', async ({ request }) => {
      sent = await request.json();
      return new HttpResponse(null, { status: 204 });
    }));
    renderApp('/channels/00000000-0000-4000-8000-000000000001');
    const field = await screen.findByLabelText('Message to #streamer, as the bot');
    await userEvent.type(field, '  hello chat  ');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('Sent.')).toBeTruthy();
    expect(sent).toEqual({ text: 'hello chat' });
    expect((field as HTMLInputElement).value).toBe('');
  });

  it('explains that the bot does not run the channel (503) and shows other errors as the server says', async () => {
    mockSession();
    mockStatus({ running: false, online: false, paused: null });
    network.use(http.post('/api/channels/00000000-0000-4000-8000-000000000001/messages', async ({ request }) => {
      const { text } = await request.json() as { text: string };
      return text === 'down'
        ? HttpResponse.json({ message: 'The bot does not run this channel.' }, { status: 503 })
        : HttpResponse.json({ message: 'The message is empty.' }, { status: 400 });
    }));
    renderApp('/channels/00000000-0000-4000-8000-000000000001');
    expect(await screen.findByText('Bot stopped')).toBeTruthy();
    const field = await screen.findByLabelText('Message to #streamer, as the bot');
    await userEvent.type(field, 'down');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect((await screen.findByRole('alert')).textContent).toContain('The bot is not running this channel');

    await userEvent.clear(field);
    await userEvent.type(field, 'other');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect((await screen.findByRole('alert')).textContent).toBe('The message is empty.');
  });
});

describe('live events', () => {
  it('shows the commands the bot runs in the channel, newest first', async () => {
    mockSession();
    mockStatus();
    const events = mockPanelEvents();
    renderApp('/channels/00000000-0000-4000-8000-000000000001');
    expect(await screen.findByText('Live updates on')).toBeTruthy();
    expect(screen.getByText(/Nothing yet/)).toBeTruthy();

    events.send({ type: 'command.executed', channelId: '00000000-0000-4000-8000-000000000001', command: '!hi', source: 'chat', response: 'Hi there!' });
    events.send({ type: 'command.executed', channelId: '00000000-0000-4000-8000-000000000007', command: '!other', source: 'chat', response: 'Not here' });
    events.sendRaw('not json');
    events.sendRaw(JSON.stringify({ type: 'unknown', channelId: 1 }));
    events.send({ type: 'command.executed', channelId: '00000000-0000-4000-8000-000000000001', command: null, source: 'event', response: 'Thanks for the follow' });

    await waitFor(() => expect(activity()).toHaveLength(2));
    expect(activity()[0]).toContain('EventThanks for the follow');
    expect(activity()[1]).toContain('!hiHi there!');
  });

  it(`keeps the last ${MAX_ACTIVITY} commands`, async () => {
    mockSession();
    mockStatus();
    const events = mockPanelEvents();
    renderApp('/channels/00000000-0000-4000-8000-000000000001');
    await screen.findByText('Live updates on');
    for (let index = 0; index < MAX_ACTIVITY + 5; index += 1) {
      events.send({ type: 'command.executed', channelId: '00000000-0000-4000-8000-000000000001', command: `!c${index}`, source: 'chat', response: '' });
    }
    await waitFor(() => expect(activity()[0]).toContain(`!c${MAX_ACTIVITY + 4}`));
    expect(activity()).toHaveLength(MAX_ACTIVITY);
  });

  it('updates the status and reloads what changed', async () => {
    mockSession();
    mockStatus({ running: true, online: false, paused: null });
    const events = mockPanelEvents();
    const { queryClient } = renderApp('/channels/00000000-0000-4000-8000-000000000001');
    await screen.findByText('Live updates on');
    await screen.findByText('Stream offline');
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    events.send({ type: 'channel.status', channelId: '00000000-0000-4000-8000-000000000001', status: { running: true, online: true, paused: null } });
    expect(await screen.findByText('Stream live')).toBeTruthy();

    events.send({ type: 'channel.changed', channelId: '00000000-0000-4000-8000-000000000001', resource: 'commands' });
    events.send({ type: 'channel.changed', channelId: '00000000-0000-4000-8000-000000000001', resource: 'import' });
    await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(2));
    expect(invalidate).toHaveBeenNthCalledWith(1, { queryKey: ['channels', '00000000-0000-4000-8000-000000000001', 'commands'] });
    expect(invalidate).toHaveBeenNthCalledWith(2, { queryKey: ['channels', '00000000-0000-4000-8000-000000000001'] });
  });

  it('goes back to the login when the server closes the events for an ended session', async () => {
    mockSession();
    mockStatus();
    const events = mockPanelEvents();
    renderApp('/channels/00000000-0000-4000-8000-000000000001');
    await screen.findByText('Live updates on');
    mockSession(null);
    events.clients.forEach((client) => client.close(1008, 'Session ended'));
    expect(await screen.findByRole('link', { name: 'Log in with Twitch' })).toBeTruthy();
  });
});
