import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanelTelemetry, Session } from '@runge-bot/contracts/session';
import type { Command, CreateCommand } from '@runge-bot/contracts/channels';
import { orderedIdeas, ideaKey } from '../../apps/web/src/channel/ideas';
import { stopPanelTelemetry } from '../../apps/web/src/telemetry/telemetryClient';
import { mockSession as mockSessionWithoutStats, mockStatus, network, renderApp, SESSION } from './helpers';

/** posthog-js, replaced: what the panel sends with statistics on. */
const posthog = vi.hoisted(() => ({
  init: vi.fn(), register: vi.fn(), capture: vi.fn(), captureException: vi.fn(), has_opted_out_capturing: vi.fn(() => false),
}));
vi.mock('posthog-js', () => ({ default: posthog }));
const tracked = posthog.capture;

const STATS: PanelTelemetry = {
  enabled: true, key: 'phc_test', host: 'https://eu.i.posthog.com', installationId: 'install-1', accountId: 'account-1',
};
const mockSession = (session: Session = SESSION) => mockSessionWithoutStats(session, STATS);

const CHANNEL = '00000000-0000-4000-8000-000000000001';
const HOME = `/channels/${CHANNEL}`;
const PROMPTED = `runge_bot_starter_pack_prompted:${CHANNEL}`;

type Writes = { commands: CreateCommand[]; events: { key: string; action: string }[]; alerts: { key: string }[] };

/** A channel with these commands and events, an overlay without alerts, and writes that answer as the server. */
const mockChannel = ({ commands = [] as Command[], actions = {} as Record<string, string> } = {}): Writes => {
  const writes: Writes = { commands: [], events: [], alerts: [] };
  let nextId = 100;
  network.use(
    http.get('/api/channels/:channelId/commands', () => HttpResponse.json(commands)),
    http.get('/api/channels/:channelId/events', () => HttpResponse.json(
      Object.entries(actions).map(([eventKey, action]) => ({ sourceType: 'eventsub', eventKey, action, description: '' })),
    )),
    http.get('/api/channels/:channelId/timers', () => HttpResponse.json([])),
    http.get('/api/channels/:channelId/lists', () => HttpResponse.json([])),
    http.get('/api/channels/:channelId/overlay/catalog', () => HttpResponse.json([])),
    http.get('/api/channels/:channelId/overlay/settings', () => HttpResponse.json({ width: 1920, height: 1080 })),
    http.get('/api/channels/:channelId/overlay', () => HttpResponse.json({ url: 'http://localhost:3000/overlay/secret-token' })),
    http.post('/api/channels/:channelId/commands', async ({ request }) => {
      const body = await request.json() as CreateCommand;
      writes.commands.push(body);
      return HttpResponse.json({ id: nextId++, aliases: body.aliases, definition: body.definition, description: body.description ?? '', allowedRoles: body.allowedRoles ?? [], isSubcommand: body.isSubcommand ?? false });
    }),
    http.put('/api/channels/:channelId/events/eventsub/:key', async ({ request, params }) => {
      const { action } = await request.json() as { action: string };
      writes.events.push({ key: String(params.key), action });
      return HttpResponse.json({ sourceType: 'eventsub', eventKey: params.key, action, description: '' });
    }),
    http.put('/api/channels/:channelId/overlay/triggers', async ({ request }) => {
      const body = await request.json() as { trigger: { eventKey: string }; enabled: boolean; elements: Record<string, unknown>[] };
      const key = `eventsub:${body.trigger.eventKey}`;
      writes.alerts.push({ key });
      return HttpResponse.json({
        key, trigger: body.trigger, enabled: body.enabled, cooldownSeconds: 0, queued: true,
        elements: body.elements.map((element, position) => ({ durationSeconds: 5, delaySeconds: 0, config: {}, ...element, id: position + 1, position })),
      });
    }),
  );
  return writes;
};

const storedCommand = (id: number, alias: string): Command => ({
  id, aliases: [alias], definition: { response: 'x' }, description: '', allowedRoles: ['BASIC'], isSubcommand: false,
});

beforeEach(() => {
  localStorage.clear();
  tracked.mockClear();
});

afterEach(() => {
  stopPanelTelemetry();
});

describe('first-run pack', () => {
  it('offers everything checked to an empty channel and adds what stays checked', async () => {
    mockSession();
    mockStatus();
    const writes = mockChannel();
    renderApp(HOME);
    const dialog = await screen.findByRole('dialog', { name: 'Your bot is in your chat!' });
    const boxes = within(dialog).getAllByRole('checkbox');
    expect(boxes).toHaveLength(9);
    expect(boxes.every((box) => (box as HTMLInputElement).checked)).toBe(true);
    expect(within(dialog).getByText('9 selected')).toBeTruthy();

    await userEvent.click(within(dialog).getByRole('checkbox', { name: '!clip' }));
    expect(within(dialog).getByText('8 selected')).toBeTruthy();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add 8' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(writes.events.map(({ key }) => key)).toEqual(['onfollow', 'onsub', 'ongift', 'onbits', 'onraid']);
    const aliases = writes.commands.map(({ aliases: [alias] }) => alias);
    expect(aliases).toEqual(expect.arrayContaining(['followage', 'uptime', 'shoutout']));
    expect(aliases).not.toContain('clip');
    expect(localStorage.getItem(PROMPTED)).toBe('1');
    expect(tracked).toHaveBeenCalledWith('first_run_pack_shown', { bot_ready: true });
    expect(tracked).toHaveBeenCalledWith('first_run_pack_completed', { commands: 3, events: 5, unchecked: 1, failed: 0, language_changed: false });
    expect(tracked).not.toHaveBeenCalledWith('first_run_pack_skipped', {});
  });

  it('writes in the language chosen in the pack', async () => {
    mockSession();
    mockStatus();
    const writes = mockChannel();
    renderApp(HOME);
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Language of the bot\'s messages' }));
    await userEvent.click(await screen.findByRole('option', { name: /Español/ }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Add 9' }));
    await waitFor(() => expect(writes.events).toHaveLength(5));
    expect(writes.events[0]!.action).toContain('Gracias');
    expect(tracked).toHaveBeenCalledWith('first_run_pack_completed', expect.objectContaining({ unchecked: 0, language_changed: true }));
  });

  it('remembers "Not now" and is not shown again', async () => {
    mockSession();
    mockStatus();
    const writes = mockChannel();
    renderApp(HOME);
    await waitFor(() => expect(tracked).toHaveBeenCalledWith('first_run_pack_shown', { bot_ready: true }));
    await userEvent.click(await screen.findByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(localStorage.getItem(PROMPTED)).toBe('1');
    expect(writes.commands).toEqual([]);
    expect(tracked).toHaveBeenCalledWith('first_run_pack_skipped', {});
  });

  it('is not shown to a channel that already answered the old starter pack, has something, or to a moderator', async () => {
    mockSession();
    mockStatus();
    mockChannel();
    localStorage.setItem(`runge_bot_starter_pack_completed:${CHANNEL}`, '1');
    const first = renderApp(HOME);
    expect(await screen.findByRole('region', { name: 'Ideas for your channel' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    first.unmount();

    localStorage.clear();
    mockChannel({ commands: [storedCommand(1, 'hola')] });
    const second = renderApp(HOME);
    expect(await screen.findByRole('region', { name: 'Ideas for your channel' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    second.unmount();

    mockChannel();
    renderApp('/channels/00000000-0000-4000-8000-000000000007');
    expect(await screen.findByRole('region', { name: 'Ideas for your channel' })).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('ideas for the channel', () => {
  it('offers what the channel lacks and removes what is added', async () => {
    mockSession();
    mockStatus();
    localStorage.setItem(PROMPTED, '1');
    const writes = mockChannel({ commands: [storedCommand(1, 'followage')], actions: { onfollow: 'Thanks!' } });
    renderApp(HOME);
    const ideas = await screen.findByRole('region', { name: 'Ideas for your channel' });
    expect(within(ideas).queryByRole('button', { name: 'Add: !followage' })).toBeNull();
    expect(within(ideas).queryByRole('button', { name: 'Add: Thanks for the follow' })).toBeNull();

    await userEvent.click(within(ideas).getByRole('button', { name: 'Add: Thanks for the sub' }));
    expect(await screen.findByText('Thanks for the sub added.')).toBeTruthy();
    expect(writes.events).toEqual([{ key: 'onsub', action: expect.stringContaining('{DATA.user_name}') }]);
    expect(tracked).toHaveBeenCalledWith('home_idea_added', { kind: 'event', id: 'onsub' });
  });

  it('shows the OBS link after the first alert', async () => {
    mockSession();
    mockStatus();
    localStorage.setItem(PROMPTED, '1');
    const writes = mockChannel({ commands: [storedCommand(1, 'hola')] });
    renderApp(HOME);
    const ideas = await screen.findByRole('region', { name: 'Ideas for your channel' });
    expect(screen.queryByText('Show your alerts on stream')).toBeNull();
    await userEvent.click(within(ideas).getByRole('button', { name: 'Add: Follow alert' }));
    expect(await screen.findByText('Show your alerts on stream')).toBeTruthy();
    expect(writes.alerts).toEqual([{ key: 'eventsub:onfollow' }]);
  });

  it('gives a moderator no alerts', async () => {
    mockSession();
    mockStatus();
    mockChannel({ commands: [storedCommand(1, 'hola')] });
    renderApp('/channels/00000000-0000-4000-8000-000000000007');
    const ideas = await screen.findByRole('region', { name: 'Ideas for your channel' });
    expect(within(ideas).getByRole('button', { name: 'Add: !followage' })).toBeTruthy();
    expect(within(ideas).queryByRole('button', { name: /alert$/ })).toBeNull();
  });

  it('orders the most useful first and the rest the same way for the same seed', () => {
    const one = orderedIdeas('channel:2026-12-23').map(ideaKey);
    expect(one.slice(0, 3)).toEqual(['event:onfollow', 'command:followage', 'alert:onfollow']);
    expect(new Set(one).size).toBe(one.length);
    expect(orderedIdeas('channel:2026-12-23').map(ideaKey)).toEqual(one);
    expect(orderedIdeas('other:2026-12-24').map(ideaKey).sort()).toEqual([...one].sort());
  });
});

describe('bot account notice', () => {
  it('recommends an account of its own while the bot is the broadcaster', async () => {
    mockSession({ ...SESSION, channels: [{ ...SESSION.channels[0]!, bot: 'streamer' }] });
    mockStatus();
    localStorage.setItem(PROMPTED, '1');
    renderApp(HOME);
    const notice = await screen.findByRole('region', { name: 'Set up the bot account' });
    expect(within(notice).getByRole('link', { name: 'Set up the bot account' }).getAttribute('href')).toBe(`${HOME}/bot`);
    expect(await screen.findByText('Bot running')).toBeTruthy();
    await userEvent.click(within(notice).getByRole('link', { name: 'Set up the bot account' }));
    expect(tracked).toHaveBeenCalledWith('bot_notice_clicked', { state: 'own_bot' });
  });

  it('says nothing when the bot has its own account', async () => {
    mockSession();
    mockStatus();
    localStorage.setItem(PROMPTED, '1');
    renderApp(HOME);
    expect(await screen.findByText('Bot running')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Set up the bot account' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Your channel has no bot.' })).toBeNull();
  });

  it('warns a channel without a bot', async () => {
    mockSession({ ...SESSION, channels: [{ ...SESSION.channels[0]!, bot: null, ready: false }] });
    mockStatus({ running: false, online: false, paused: null });
    localStorage.setItem(PROMPTED, '1');
    renderApp(HOME);
    const notice = await screen.findByRole('region', { name: 'Your channel has no bot.' });
    expect(within(notice).getByRole('link', { name: 'Link an account' }).getAttribute('href')).toBe(`${HOME}/bot`);
    expect(await screen.findByText('No bot')).toBeTruthy();
    expect(screen.getByText('Stream offline')).toBeTruthy();
    await userEvent.click(within(notice).getByRole('link', { name: 'Link an account' }));
    expect(tracked).toHaveBeenCalledWith('bot_notice_clicked', { state: 'no_bot' });
  });
});
