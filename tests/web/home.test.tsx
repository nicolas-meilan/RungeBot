import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanelTelemetry, Session } from '@runge-bot/contracts/session';
import type { Command, CreateCommand, Reaction, SaveReaction } from '@runge-bot/contracts/channels';
import { orderedIdeas, ideaKey } from '../../apps/web/src/channel/ideas';
import { twitchPreset } from '../../apps/web/src/content/commands/twitchPresets';
import { BASE_ALERT_EVENTS } from '../../apps/web/src/content/overlay/baseAlerts';
import { previewAlertUrl } from '../../apps/web/src/channel/previewAlert';
import { PREVIEW_EVENTS } from '../../apps/web/src/channel/previewSamples';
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

type Writes = { commands: CreateCommand[]; events: { key: string; action: string }[]; alerts: { key: string }[]; reactions: SaveReaction[]; clipId?: number };

/** A channel with these commands and events, an overlay without alerts, and writes that answer as the server. */
const mockChannel = ({ commands = [] as Command[], actions = {} as Record<string, string>, reactions = [] as Reaction[] } = {}): Writes => {
  const writes: Writes = { commands: [], events: [], alerts: [], reactions: [] };
  let nextId = 100;
  network.use(
    http.get('/api/channels/:channelId/commands', () => HttpResponse.json(commands)),
    http.get('/api/channels/:channelId/events', () => HttpResponse.json(
      Object.entries(actions).map(([eventKey, action]) => ({ sourceType: 'eventsub', eventKey, action, description: '' })),
    )),
    http.get('/api/channels/:channelId/reactions', () => HttpResponse.json(reactions)),
    http.post('/api/channels/:channelId/reactions', async ({ request }) => {
      const body = await request.json() as SaveReaction;
      writes.reactions.push(body);
      return HttpResponse.json({ id: nextId++, description: '', cooldownSeconds: 30, ...body });
    }),
    http.get('/api/channels/:channelId/timers', () => HttpResponse.json([])),
    http.get('/api/channels/:channelId/lists', () => HttpResponse.json([])),
    http.get('/api/channels/:channelId/overlay/catalog', () => HttpResponse.json([])),
    http.get('/api/channels/:channelId/overlay/connections', () => HttpResponse.json({ alerts: false, music: null, used: false })),
    http.get('/api/channels/:channelId/overlay/settings', () => HttpResponse.json({ width: 1920, height: 1080 })),
    http.get('/api/channels/:channelId/overlay', () => HttpResponse.json({ url: 'http://localhost:3000/overlay/secret-token' })),
    http.post('/api/channels/:channelId/commands', async ({ request }) => {
      const body = await request.json() as CreateCommand;
      writes.commands.push(body);
      if (body.aliases[0] === 'clip') writes.clipId = nextId;
      return HttpResponse.json({ id: nextId++, aliases: body.aliases, definition: body.definition, description: body.description ?? '', allowedRoles: body.allowedRoles ?? [], isSubcommand: body.isSubcommand ?? false, counter: 0 });
    }),
    http.put('/api/channels/:channelId/events/eventsub/:key', async ({ request, params }) => {
      const { action } = await request.json() as { action: string };
      writes.events.push({ key: String(params.key), action });
      return HttpResponse.json({ sourceType: 'eventsub', eventKey: params.key, action, description: '' });
    }),
    http.put('/api/channels/:channelId/overlay/triggers', async ({ request }) => {
      const body = await request.json() as { trigger: { eventKey?: string; commandId?: number }; enabled: boolean; elements: Record<string, unknown>[] };
      const key = body.trigger.commandId ? `command:${body.trigger.commandId}` : `eventsub:${body.trigger.eventKey}`;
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
  id, aliases: [alias], definition: { response: 'x' }, description: '', allowedRoles: ['BASIC'], isSubcommand: false, counter: 0,
});

/** The names of every idea on offer, going around with the arrow. */
const allIdeas = async (region: HTMLElement): Promise<string[]> => {
  const names = new Set<string>();
  for (let page = 0; page < 20; page += 1) {
    within(region).getAllByRole('button', { name: /^Add: / }).forEach((button) => names.add(button.getAttribute('aria-label')!));
    const next = within(region).queryByRole('button', { name: 'More ideas' });
    if (next) await userEvent.click(next);
  }
  return [...names];
};

beforeEach(() => {
  localStorage.clear();
  tracked.mockClear();
});

afterEach(() => {
  stopPanelTelemetry();
});

describe('first-run pack', () => {
  it('shows what the bot will do and turns it all on with one click, then where to put the alerts in OBS', async () => {
    mockSession();
    mockStatus();
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const writes = mockChannel();
    renderApp(HOME);
    const dialog = await screen.findByRole('dialog', { name: 'Your bot is in your chat! 🎉' });
    // No choices to make: no checkboxes, only the language.
    expect(within(dialog).queryByRole('checkbox')).toBeNull();
    expect(within(dialog).getByText('9 commands')).toBeTruthy();
    expect(within(dialog).getByText('6 thank-yous')).toBeTruthy();
    expect(within(dialog).getByText('7 alerts')).toBeTruthy();
    // The preview: the bot (by its name) thanks the first event, and the real base alert shows it, silent.
    expect(within(dialog).getByTestId('first-run-thanks').textContent).toBe('BOTbotty: Thanks for the follow, lunavioleta! 💜');
    const alert = within(dialog).getByTitle('And on your stream') as HTMLIFrameElement;
    expect(alert.src).toContain('/alert/?');
    expect(alert.src).toContain('lunavioleta');
    expect(alert.src).toContain('vol=0');

    await userEvent.click(within(dialog).getByRole('button', { name: 'Turn it all on' }));
    const obs = await screen.findByRole('dialog', { name: 'Show your alerts on stream' });
    expect(writes.events.map(({ key }) => key)).toEqual(['onfollow', 'onsub', 'onresub', 'ongift', 'onbits', 'onraid']);
    expect(writes.alerts.map(({ key }) => key)).toEqual(['eventsub:onfollow', 'eventsub:onsub', 'eventsub:onresub', 'eventsub:ongift', 'eventsub:onbits', 'eventsub:onraid', `command:${writes.clipId}`]);
    expect(writes.commands.map(({ aliases: [alias] }) => alias)).toEqual(expect.arrayContaining(['followage', 'uptime', 'clip', 'shoutout', 'title', 'game', 'playing', 'dice', 'lurk']));
    expect(localStorage.getItem(PROMPTED)).toBe('1');
    expect(tracked).toHaveBeenCalledWith('first_run_pack_completed', { commands: 9, events: 6, alerts: 7, failed: 0, language_changed: false });

    // The link is copied, never shown.
    expect(within(obs).getByRole('status', { name: 'Overlay link' }).textContent).not.toContain('secret-token');
    expect(within(obs).getByText(/width 1920 and height 1080/)).toBeTruthy();
    await userEvent.click(within(obs).getByRole('button', { name: 'Copy link' }));
    expect(writeText).toHaveBeenCalledWith('http://localhost:3000/overlay/secret-token');
    expect(await within(obs).findByRole('button', { name: 'Link copied' })).toBeTruthy();
    await userEvent.click(within(obs).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(tracked).not.toHaveBeenCalledWith('first_run_pack_skipped', {});
  });

  it('goes through the events as each alert ends, and only while the window is shown', async () => {
    mockSession();
    mockStatus();
    mockChannel();
    renderApp(HOME);
    const dialog = await screen.findByRole('dialog');
    const ended = () => {
      // happy-dom loads no page in the frame: the alert's window is a stand-in, the source of its message.
      const frame = within(dialog).getByTitle('And on your stream');
      const page = new EventTarget() as unknown as Window;
      Object.defineProperty(frame, 'contentWindow', { value: page, configurable: true });
      window.dispatchEvent(new MessageEvent('message', { data: { type: 'RUNGE_PAGE_DONE' }, source: page as unknown as MessageEventSource }));
    };
    // A message from anything but the alert changes nothing.
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'RUNGE_PAGE_DONE' } }));
    expect(within(dialog).getByTestId('first-run-thanks').textContent).toContain('Thanks for the follow');
    act(ended);
    await waitFor(() => expect(within(dialog).getByTestId('first-run-thanks').textContent).toBe('BOTbotty: Thanks for subscribing, lunavioleta! 🎉'));
    expect((within(dialog).getByTitle('And on your stream') as HTMLIFrameElement).src).not.toContain('gifted');
    act(ended);
    await waitFor(() => expect(within(dialog).getByTestId('first-run-thanks').textContent).toContain('8 months and counting'));
    act(ended);
    await waitFor(() => expect(within(dialog).getByTestId('first-run-thanks').textContent).toContain('for gifting 5 subs'));

    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(within(dialog).queryByTitle('And on your stream')).toBeNull();
    hidden.mockRestore();
    act(() => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(within(dialog).getByTitle('And on your stream')).toBeTruthy();
  });

  it('writes and previews in the language chosen in the pack, and closes when nothing showed on screen', async () => {
    mockSession();
    mockStatus();
    const writes = mockChannel();
    network.use(http.put('/api/channels/:channelId/overlay/triggers', () => HttpResponse.json({ message: 'No.' }, { status: 400 })));
    renderApp(HOME);
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Language of the bot\'s messages' }));
    await userEvent.click(await screen.findByRole('option', { name: /Español/ }));
    expect(within(dialog).getByTestId('first-run-thanks').textContent).toBe('BOTbotty: ¡Gracias por el follow, lunavioleta! 💜');
    expect(within(dialog).getByText(/^!followage · !uptime · !clip · !/)).toBeTruthy();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Turn it all on' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(writes.events[0]!.action).toContain('Gracias');
    expect(await screen.findByText('Some items could not be added. Try again from the ideas in your home.')).toBeTruthy();
    expect(tracked).toHaveBeenCalledWith('first_run_pack_completed', expect.objectContaining({ alerts: 0, failed: 7, language_changed: true }));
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

  it('offers a greeting, which creates a reaction, and never the end of the stream', async () => {
    mockSession();
    mockStatus();
    localStorage.setItem(PROMPTED, '1');
    const writes = mockChannel({ commands: [storedCommand(1, 'followage')], actions: { onfollow: 'Thanks!' } });
    const page = renderApp(HOME);
    const ideas = await screen.findByRole('region', { name: 'Ideas for your channel' });
    expect(await allIdeas(ideas)).not.toContain('Add: The stream ended');
    page.unmount();

    renderApp(HOME);
    await userEvent.click(await screen.findByRole('button', { name: 'Add: Chat greeting' }));
    expect(await screen.findByText('Chat greeting added.')).toBeTruthy();
    expect(writes.reactions).toEqual([{ phrases: ['hi', 'hello', 'good evening'], action: 'Hi, {USER.displayName}! Welcome to the stream 💜' }]);
  });

  it('does not offer the greeting to a channel that already answers one', async () => {
    mockSession();
    mockStatus();
    localStorage.setItem(PROMPTED, '1');
    mockChannel({ commands: [storedCommand(1, 'hola')], reactions: [{ id: 1, phrases: ['hola'], action: 'x', description: '', cooldownSeconds: 30 }] });
    renderApp(HOME);
    const ideas = await screen.findByRole('region', { name: 'Ideas for your channel' });
    expect(await allIdeas(ideas)).not.toContain('Add: Chat greeting');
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

  it('offers the alert of !clip only to a channel whose !clip makes the clip', async () => {
    mockSession();
    mockStatus();
    localStorage.setItem(PROMPTED, '1');
    const { command } = twitchPreset('en', 'clip');
    const writes = mockChannel({ commands: [{ ...storedCommand(7, 'clip'), definition: command.definition }] });
    const page = renderApp(HOME);
    const clip = await screen.findByRole('region', { name: 'Ideas for your channel' });
    for (let more = 0; more < 20 && !within(clip).queryByRole('button', { name: 'Add: Clip on screen' }); more += 1) {
      await userEvent.click(within(clip).getByRole('button', { name: 'More ideas' }));
    }
    await userEvent.click(within(clip).getByRole('button', { name: 'Add: Clip on screen' }));
    await waitFor(() => expect(writes.alerts).toEqual([{ key: 'command:7' }]));
    page.unmount();

    mockChannel({ commands: [storedCommand(7, 'clip')] });
    renderApp(HOME);
    await screen.findByRole('button', { name: 'Add: Follow alert' });
    expect(await allIdeas(screen.getByRole('region', { name: 'Ideas for your channel' }))).not.toContain('Add: Clip on screen');
  });

  it('gives a moderator no alerts', async () => {
    mockSession();
    mockStatus();
    mockChannel({ commands: [storedCommand(1, 'hola')] });
    renderApp('/channels/00000000-0000-4000-8000-000000000007');
    const ideas = await screen.findByRole('region', { name: 'Ideas for your channel' });
    expect(within(ideas).getByRole('button', { name: 'Add: !followage' })).toBeTruthy();
    expect((await allIdeas(ideas)).filter((name) => name.endsWith('alert'))).toEqual([]);
  });

  it('orders the most useful first and the rest the same way for the same seed', () => {
    const one = orderedIdeas('channel:2026-12-23').map(ideaKey);
    expect(one.slice(0, 3)).toEqual(['event:onfollow', 'command:followage', 'alert:onfollow']);
    expect(new Set(one).size).toBe(one.length);
    expect(orderedIdeas('channel:2026-12-23').map(ideaKey)).toEqual(one);
    expect(orderedIdeas('other:2026-12-24').map(ideaKey).sort()).toEqual([...one].sort());
  });
});

describe('first-run preview', () => {
  it('fills every alert of the preview with the sample, silent and without what only the overlay knows', () => {
    expect(PREVIEW_EVENTS).toEqual(BASE_ALERT_EVENTS);
    for (const language of ['en', 'es'] as const) {
      for (const event of PREVIEW_EVENTS) {
        const url = new URL(previewAlertUrl(language, event));
        expect(decodeURIComponent(url.href)).not.toContain('{');
        expect(url.searchParams.get('vol')).toBe('0');
        expect(url.searchParams.get('dur')).toBe('5');
        expect(url.searchParams.get('lite')).toBe('1');
        expect(url.pathname.endsWith('/alert/')).toBe(true);
      }
    }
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
    // Dark text on the yellow button, also on hover.
    expect(within(notice).getByRole('link', { name: 'Link an account' }).className).toContain('hover:text-bg');
    expect(await screen.findByText('No bot')).toBeTruthy();
    expect(screen.getByText('Stream offline')).toBeTruthy();
    await userEvent.click(within(notice).getByRole('link', { name: 'Link an account' }));
    expect(tracked).toHaveBeenCalledWith('bot_notice_clicked', { state: 'no_bot' });
  });
});

describe('the summary of the last stream', () => {
  const answer = (endedAt: number) => ({
    at: 0,
    total: 2,
    photos: {},
    summary: {
      startedAt: endedAt - (3 * 60 + 12) * 60_000, endedAt, messages: 2, people: 1, followers: 0, subs: 0,
      chatters: [{ twitchId: '1', name: 'Lola', messages: 2 }], winner: { twitchId: '2', prize: 'Keyboard', name: 'mati', people: 4 },
      giveaways: 1, requester: null, raids: null,
    },
  });
  const SHOWN = 'runge_bot_stream_summary_shown:';
  const ended = (endedAt: number, status?: Parameters<typeof mockStatus>[0]) => {
    localStorage.setItem(PROMPTED, '1');
    mockSession();
    mockChannel();
    mockStatus(status);
    network.use(http.get('/api/channels/:channelId/stream-summary', () => HttpResponse.json(answer(endedAt))));
    renderApp(HOME);
  };

  it('offers the image of a stream that just ended, without opening it yet', async () => {
    ended(Date.now());
    const line = await screen.findByRole('region', { name: 'Stream summary' });
    expect(line.textContent).toContain('Your stream lasted 3 h 12 min.');
    expect(line.textContent).not.toContain('mati');
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(within(line).getByRole('button', { name: /Your recap is ready/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Nice stream! Here is how it went' });
    expect(within(dialog).getByRole('button', { name: 'Save image' })).toBeTruthy();
    expect((await within(dialog).findByRole('button', { name: 'Older stream' })).hasAttribute('disabled')).toBe(false);
    // Seen from the home, it will not open by itself later.
    expect(Object.keys(localStorage).some((key) => key.startsWith(SHOWN))).toBe(true);
  });

  it('opens by itself, once, some minutes after the stream ended', async () => {
    ended(Date.now() - 6 * 60_000);
    const dialog = await screen.findByRole('dialog', { name: 'Nice stream! Here is how it went' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(Object.keys(localStorage).some((key) => key.startsWith(SHOWN))).toBe(true);
  });

  it('opens when the panel opens long after, but not while live again nor a second time', async () => {
    const endedAt = Date.now() - 48 * 3_600_000;
    ended(endedAt, { running: true, online: true, paused: null });
    await screen.findByRole('region', { name: 'Stream summary' });
    await screen.findByText('Stream live');
    expect(screen.queryByRole('dialog')).toBeNull();
    cleanup();

    ended(endedAt);
    await screen.findByRole('dialog', { name: 'Nice stream! Here is how it went' });
    cleanup();

    ended(endedAt);
    await screen.findByRole('region', { name: 'Stream summary' });
    await screen.findByText('Stream offline');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('ready line', () => {
  const ready = () => screen.queryByText('Ready for your stream');
  const connections = (used: boolean) => network.use(
    http.get('/api/channels/:channelId/overlay/connections', () => HttpResponse.json({ alerts: false, music: null, used })),
  );

  beforeEach(() => {
    localStorage.setItem(PROMPTED, '1');
    mockSession();
  });

  it('says so once something is loaded, and suggests the source until a page of the overlay connected', async () => {
    mockStatus();
    mockChannel({ commands: [storedCommand(1, 'hi')] });
    renderApp(HOME);
    expect(await screen.findByText('Ready for your stream')).toBeTruthy();
    await userEvent.click(await screen.findByRole('button', { name: 'Add alerts and music to your stream' }));
    expect(await screen.findByTestId('overlay-browser-source')).toBeTruthy();
  });

  it('suggests nothing once the source was used', async () => {
    mockStatus();
    mockChannel({ actions: { onfollow: 'Thanks' } });
    connections(true);
    renderApp(HOME);
    expect(await screen.findByText('Ready for your stream')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add alerts and music to your stream' })).toBeNull();
  });

  it.each([
    ['nothing is loaded', { running: true, online: false, paused: null }, []],
    ['the bot is paused', { running: false, online: false, paused: 'manual' as const }, [storedCommand(1, 'hi')]],
  ])('is not there, and warns of nothing, while %s', async (_, status, commands) => {
    mockStatus(status);
    mockChannel({ commands });
    const music = vi.fn();
    network.use(http.get('/api/channels/:channelId/music', () => {
      music();
      return HttpResponse.json({ message: 'No music.' }, { status: 404 });
    }));
    renderApp(HOME);
    expect(await screen.findByRole('region', { name: 'Ideas for your channel' })).toBeTruthy();
    if (status.running) await waitFor(() => expect(music).toHaveBeenCalled());
    expect(ready()).toBeNull();
  });
});
