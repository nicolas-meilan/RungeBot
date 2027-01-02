import { completionStatus, currentCompletions, startCompletion } from '@codemirror/autocomplete';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type { Event, Timer } from '@runge-bot/contracts/channels';
import { findToast, mockExportDownload, mockPanelEvents, mockSession, network, renderApp, templateEditor, templateValue, writeTemplate } from './helpers';

type Received = Array<{ method: string; path: string; body?: unknown }>;

const mockEvents = (initial: Event[]) => {
  let events = [...initial];
  const received: Received = [];
  network.use(
    http.get('/api/channels/00000000-0000-4000-8000-000000000001/events', () => HttpResponse.json(events)),
    http.put('/api/channels/00000000-0000-4000-8000-000000000001/events/:sourceType/:eventKey', async ({ params, request }) => {
      const body = await request.json() as { action: string; description: string };
      const path = `/events/${String(params.sourceType)}/${String(params.eventKey)}`;
      received.push({ method: 'PUT', path, body });
      if (!body.action.trim()) return HttpResponse.json({ message: 'The action cannot be empty.' }, { status: 400 });
      const event = { sourceType: params.sourceType as Event['sourceType'], eventKey: String(params.eventKey).toLowerCase(), ...body };
      events = [...events.filter((each) => each.sourceType !== event.sourceType || each.eventKey !== event.eventKey), event];
      return HttpResponse.json(event);
    }),
    http.delete('/api/channels/00000000-0000-4000-8000-000000000001/events/:sourceType/:eventKey', ({ params }) => {
      received.push({ method: 'DELETE', path: `/events/${String(params.sourceType)}/${String(params.eventKey)}` });
      events = events.filter((each) => each.eventKey !== params.eventKey);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return received;
};

const FOLLOW: Event = { sourceType: 'eventsub', eventKey: 'onfollow', action: 'Gracias {DATA.user_name}', description: '' };
const HYDRATE: Event = { sourceType: 'powerup', eventKey: 'hydrate!', action: 'Agua', description: 'Tomar agua' };

const rowOf = (region: string, name: string) => within(screen.getByRole('region', { name: region }))
  .getByRole('cell', { name }).closest('tr')!;

describe('events', () => {
  it('keeps the events guide available when the commands guide was dismissed', async () => {
    localStorage.setItem('runge_bot_manual_commands_guide_dismissed:00000000-0000-4000-8000-000000000001', '1');
    mockSession();
    mockEvents([]);
    renderApp('/channels/00000000-0000-4000-8000-000000000001/events');

    await userEvent.click(await screen.findByRole('link', { name: 'Set up Follow' }));
    expect(await screen.findByText(/FIRST TIME · 1 OF 4/)).toBeTruthy();
  });

  it('shows every Twitch event with its action and the rewards with their own', async () => {
    mockSession();
    mockEvents([FOLLOW, HYDRATE]);
    renderApp('/channels/00000000-0000-4000-8000-000000000001/events');
    expect(await screen.findByRole('heading', { level: 1, name: 'Events' })).toBeTruthy();
    await screen.findByRole('region', { name: 'Twitch events' });
    expect(within(rowOf('Twitch events', 'Follow')).getByText('Gracias {DATA.user_name}')).toBeTruthy();
    expect(within(rowOf('Twitch events', 'Raid')).getByText('Not set')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Twitch events' })).getAllByRole('row')).toHaveLength(12);
    expect(within(rowOf('Channel point rewards', 'hydrate!')).getByText('Tomar agua')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Delete Raid' })).toBeNull();
  });

  it('lists configured Twitch events first and unconfigured ones at the end', async () => {
    mockSession();
    mockEvents([
      { sourceType: 'eventsub', eventKey: 'onraid', action: 'Raid!', description: '' },
      FOLLOW,
    ]);
    renderApp('/channels/00000000-0000-4000-8000-000000000001/events');
    const region = await screen.findByRole('region', { name: 'Twitch events' });
    const names = within(region).getAllByRole('row').slice(1).map((row) => (row as HTMLTableRowElement).cells[0].textContent);
    expect(names.slice(0, 2)).toEqual(['Follow', 'Raid']);
    expect(names.slice(2)).toEqual([
      'Subscription', 'Resub', 'Gifted subs', 'Bits', 'Any reward', 'Every redemption', 'Channel update', 'Stream starts', 'Stream ends',
    ]);
  });

  it('sets up a Twitch event and shows what the server refuses', async () => {
    mockSession();
    const received = mockEvents([FOLLOW]);
    const { history } = renderApp('/channels/00000000-0000-4000-8000-000000000001/events');
    await userEvent.click(await screen.findByRole('link', { name: 'Set up Raid' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Raid' })).toBeTruthy();
    expect(screen.getByText('Incoming raid.')).toBeTruthy();
    await writeTemplate('Action', ' ');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const errorToast = screen.getByRole('region', { name: 'Notifications' });
    expect(within(errorToast).getByText('Could not save event: The action cannot be empty.')).toBeTruthy();
    expect(within(errorToast).queryByText('The action cannot be empty.')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    await userEvent.click(within(errorToast).getByRole('button', { name: 'Close notification' }));

    await writeTemplate('Action', '{command=(!onraid {DATA})}');
    await userEvent.type(screen.getByLabelText('Description'), 'Raids');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(history.location.pathname).toBe('/channels/00000000-0000-4000-8000-000000000001/events'));
    expect(received.at(-1)).toEqual({
      method: 'PUT', path: '/events/eventsub/onraid', body: { action: '{command=(!onraid {DATA})}', description: 'Raids' },
    });
    expect((await screen.findByLabelText('Search') as HTMLInputElement).value).toBe('Raid');
    expect(await screen.findByText('{command=(!onraid {DATA})}')).toBeTruthy();
    const toastRegion = screen.getByRole('region', { name: 'Notifications' });
    await userEvent.click(within(toastRegion).getByRole('link', { name: /Event Raid added/ }));
    await waitFor(() => expect(history.location.pathname).toBe('/channels/00000000-0000-4000-8000-000000000001/events/eventsub/onraid'));
  });

  it('edits an event with its current action', async () => {
    mockSession();
    mockEvents([FOLLOW]);
    renderApp('/channels/00000000-0000-4000-8000-000000000001/events/eventsub/onfollow');
    expect(await templateValue('Action')).toBe('Gracias {DATA.user_name}');

    network.use(http.put('/api/channels/00000000-0000-4000-8000-000000000001/events/:sourceType/:eventKey', () => HttpResponse.error(), { once: true }));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await findToast('Could not save event: Could not reach the server. Check that the bot is running.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await findToast('Event Follow saved')).toBeTruthy();
  });

  it('colors the action, without the spell checker, and suggests everything the event brings', async () => {
    mockSession();
    mockEvents([]);
    network.use(http.get('/api/channels/00000000-0000-4000-8000-000000000001/lists', () => HttpResponse.json([])));
    renderApp('/channels/00000000-0000-4000-8000-000000000001/events/eventsub/onraid');
    const editor = await templateEditor('Action');
    expect(editor.contentDOM.getAttribute('spellcheck')).toBe('false');
    expect(editor.contentDOM.getAttribute('aria-required')).toBe('true');

    await writeTemplate('Action', 'Hola {if=({DATA.viewers} > 5 / a / b)} {VALUE');
    const colored = (type: string) => [...editor.dom.querySelectorAll(`.tpl-${type}`)].map((node) => node.textContent);
    expect([colored('function'), colored('variable'), colored('number')]).toEqual([['if'], ['DATA.viewers', 'VALUE'], ['5']]);
    expect(editor.dom.querySelector('.tpl-error')?.getAttribute('title')).toBe('Never closes.');

    await writeTemplate('Action', '{}');
    act(() => {
      editor.dispatch({ selection: { anchor: 1 } });
      startCompletion(editor);
    });
    await waitFor(() => expect(completionStatus(editor.state)).toBe('active'));
    const offered = currentCompletions(editor.state);
    expect(offered.slice(0, 7).map(({ label }) => label)).toEqual([
      '{DATA.from_broadcaster_user_name}', '{DATA.from_broadcaster_user_login}', '{DATA.from_broadcaster_user_id}', '{DATA.viewers}',
      '{DATA.to_broadcaster_user_name}', '{DATA.to_broadcaster_user_login}', '{DATA.to_broadcaster_user_id}',
    ]);
    expect(offered.map(({ label }) => label)).toEqual(expect.arrayContaining(['{USER.displayName}', '{if=(…)}']));
    expect(offered.map(({ label }) => label)).not.toContain('{TWITCH_USER_ACCESS_TOKEN}');
    const viewers = offered.find(({ label }) => label === '{DATA.viewers}')!;
    act(() => (viewers.apply as (view: typeof editor, completion: typeof viewers, from: number, to: number) => void)(editor, viewers, 0, 1));
    expect(await templateValue('Action')).toBe('{DATA.viewers}');

    await userEvent.click(screen.getByRole('button', { name: 'Variables and functions' }));
    const panel = await screen.findByRole('dialog', { name: 'Variables and functions' });
    expect(within(panel).getByText('{DATA.from_broadcaster_user_login}')).toBeTruthy();
    expect(within(panel).getByText('How many viewers the raid brings.')).toBeTruthy();
  });

  it('asks for the action before saving', async () => {
    mockSession();
    const received = mockEvents([]);
    renderApp('/channels/00000000-0000-4000-8000-000000000001/events/eventsub/onraid');
    await writeTemplate('Action', '');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(received).toEqual([]);
  });

  it('adds the action of a channel point reward by its title', async () => {
    mockSession();
    const received = mockEvents([]);
    const { history } = renderApp('/channels/00000000-0000-4000-8000-000000000001/events');
    expect(await screen.findByText(/No reward has its own action/)).toBeTruthy();
    await userEvent.click(screen.getByRole('link', { name: 'New reward action' }));
    await userEvent.type(await screen.findByLabelText('Reward title'), 'Hydrate!');
    await writeTemplate('Action', 'Agua');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(history.location.pathname).toBe('/channels/00000000-0000-4000-8000-000000000001/events'));
    expect(received).toEqual([{ method: 'PUT', path: '/events/powerup/Hydrate!', body: { action: 'Agua', description: '' } }]);
    expect((await screen.findByLabelText('Search') as HTMLInputElement).value).toBe('hydrate!');
    expect(await within(screen.getByRole('region', { name: 'Channel point rewards' })).findByText('hydrate!')).toBeTruthy();
    const toastRegion = screen.getByRole('region', { name: 'Notifications' });
    await userEvent.click(within(toastRegion).getByRole('link', { name: /Event hydrate! added/ }));
    await waitFor(() => expect(history.location.pathname).toBe('/channels/00000000-0000-4000-8000-000000000001/events/powerup/hydrate!'));
  });

  it('downloads the export archive of a configured event, and offers none for one not set up', async () => {
    mockSession();
    mockEvents([FOLLOW, HYDRATE]);
    const { archive, saved } = mockExportDownload('events/powerup/hydrate!');
    renderApp('/channels/00000000-0000-4000-8000-000000000001/events');
    await screen.findByRole('region', { name: 'Twitch events' });
    expect(within(rowOf('Twitch events', 'Follow')).getByRole('button', { name: 'Export Follow' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Export Raid' })).toBeNull();
    await userEvent.click(within(rowOf('Channel point rewards', 'hydrate!')).getByRole('button', { name: /^Export / }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]!.name).toBe('runge-bot-hydrate.zip');
    expect(new Uint8Array(await saved[0]!.blob.arrayBuffer())).toEqual(archive);
  });

  it('deletes an action after confirming', async () => {
    mockSession();
    const received = mockEvents([FOLLOW]);
    renderApp('/channels/00000000-0000-4000-8000-000000000001/events');
    await userEvent.click(await screen.findByRole('button', { name: 'Delete Follow' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(within(rowOf('Twitch events', 'Follow')).getByText('Not set')).toBeTruthy());
    expect(received).toEqual([{ method: 'DELETE', path: '/events/eventsub/onfollow' }]);
    expect(await findToast('Event Follow deleted')).toBeTruthy();
  });
});

const REDES: Timer = { name: 'redes', intervalMinutes: 15, minChatLines: 0, action: 'Seguime', description: 'Redes' };

const mockTimers = (initial: Timer[]) => {
  let timers = [...initial];
  const received: Received = [];
  network.use(
    http.get('/api/channels/00000000-0000-4000-8000-000000000001/timers', () => HttpResponse.json(timers)),
    http.put('/api/channels/00000000-0000-4000-8000-000000000001/timers/:name', async ({ params, request }) => {
      const body = await request.json() as Omit<Timer, 'name'>;
      received.push({ method: 'PUT', path: `/timers/${String(params.name)}`, body });
      if (body.intervalMinutes > 1440) return HttpResponse.json({ message: 'The timer minutes must be a whole number between 1 and 1440.' }, { status: 400 });
      const timer = { name: String(params.name), ...body };
      timers = [...timers.filter((each) => each.name !== timer.name), timer];
      return HttpResponse.json(timer);
    }),
    http.delete('/api/channels/00000000-0000-4000-8000-000000000001/timers/:name', ({ params }) => {
      received.push({ method: 'DELETE', path: `/timers/${String(params.name)}` });
      timers = timers.filter((each) => each.name !== params.name);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return { received, set: (next: Timer[]) => { timers = next; } };
};

const timerNames = () => within(screen.getByRole('table')).getAllByRole('row').slice(1)
  .map((row) => (row as HTMLTableRowElement).cells[0].textContent);

describe('timers', () => {
  it('lists the timers and creates one', async () => {
    mockSession();
    const api = mockTimers([REDES]);
    const { history } = renderApp('/channels/00000000-0000-4000-8000-000000000001/timers');
    expect(await screen.findByText('Every 15 minutes')).toBeTruthy();
    await userEvent.click(screen.getByRole('link', { name: 'New timer' }));
    await userEvent.type(await screen.findByLabelText('Name'), 'agua');
    const minutes = screen.getByLabelText('Every (minutes)');
    await userEvent.clear(minutes);
    await userEvent.type(minutes, '5000');
    await writeTemplate('Action', 'Tomen agua');
    await userEvent.click(screen.getByRole('button', { name: 'Create timer' }));
    const errorToast = screen.getByRole('region', { name: 'Notifications' });
    expect(within(errorToast).getByText('Could not save timer: The minutes must be a whole number between 1 and 1440.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    await userEvent.click(within(errorToast).getByRole('button', { name: 'Close notification' }));

    await userEvent.clear(minutes);
    await userEvent.type(minutes, '60');
    await userEvent.click(screen.getByRole('button', { name: 'Create timer' }));
    await waitFor(() => expect(history.location.pathname).toBe('/channels/00000000-0000-4000-8000-000000000001/timers'));
    expect(api.received.at(-1)).toEqual({ method: 'PUT', path: '/timers/agua', body: { intervalMinutes: 60, minChatLines: 0, action: 'Tomen agua', description: '' } });
    expect((await screen.findByLabelText('Search') as HTMLInputElement).value).toBe('agua');
    await waitFor(() => expect(timerNames()).toEqual(['agua']));

    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(timerNames()).toEqual(['redes', 'agua']));

    const toastRegion = screen.getByRole('region', { name: 'Notifications' });
    await userEvent.click(within(toastRegion).getByRole('link', { name: /Timer agua added/ }));
    await waitFor(() => expect(history.location.pathname).toBe('/channels/00000000-0000-4000-8000-000000000001/timers/agua'));
  });

  it('downloads the export archive of a timer', async () => {
    mockSession();
    mockTimers([REDES]);
    const { saved } = mockExportDownload('timers/redes');
    renderApp('/channels/00000000-0000-4000-8000-000000000001/timers');
    await userEvent.click(await screen.findByRole('button', { name: 'Export redes' }));
    await waitFor(() => expect(saved.map(({ name }) => name)).toEqual(['runge-bot-redes.zip']));
  });

  it('edits a timer without changing its name', async () => {
    mockSession();
    const api = mockTimers([REDES]);
    renderApp('/channels/00000000-0000-4000-8000-000000000001/timers');
    await userEvent.click(await screen.findByRole('link', { name: 'Edit redes' }));
    expect(await templateValue('Action')).toBe('Seguime');
    expect(screen.queryByLabelText('Name')).toBeNull();
    await userEvent.clear(screen.getByLabelText('Every (minutes)'));
    await userEvent.type(screen.getByLabelText('Every (minutes)'), '30');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Every 30 minutes')).toBeTruthy();
    expect(await findToast('Timer redes saved')).toBeTruthy();
    expect(api.received).toEqual([{ method: 'PUT', path: '/timers/redes', body: { intervalMinutes: 30, minChatLines: 0, action: 'Seguime', description: 'Redes' } }]);
  });

  it('deletes a timer after confirming and reloads on changes from elsewhere', async () => {
    mockSession();
    const api = mockTimers([REDES, { ...REDES, name: 'agua' }]);
    const events = mockPanelEvents();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/timers');
    await waitFor(() => expect(timerNames()).toEqual(['redes', 'agua']));
    await userEvent.click(screen.getByRole('button', { name: 'Delete redes' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(timerNames()).toEqual(['agua']));
    expect(await findToast('Timer redes deleted')).toBeTruthy();

    await waitFor(() => expect(events.clients).toHaveLength(1));
    api.set([]);
    events.send({ type: 'channel.changed', channelId: '00000000-0000-4000-8000-000000000001', resource: 'timers' });
    expect(await screen.findByText('No timers yet.')).toBeTruthy();
  });

  it('says when a timer does not exist', async () => {
    mockSession();
    mockTimers([]);
    renderApp('/channels/00000000-0000-4000-8000-000000000001/timers/nada');
    expect((await screen.findByRole('alert')).textContent).toBe('Timer nada not found.');
  });
});

describe('the wait and the Discord warning of events', () => {
  it('saves the wait, and says from when the one of the stream start counts', async () => {
    mockSession();
    const received = mockEvents([]);
    renderApp('/channels/00000000-0000-4000-8000-000000000001/events/eventsub/onstreamonline');
    expect(await screen.findByText(/Counts from when the stream drops/)).toBeTruthy();
    await writeTemplate('Action', 'Live');
    await userEvent.type(screen.getByLabelText('Wait (seconds)'), '900');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(received[0]?.body).toMatchObject({ action: 'Live', cooldownSeconds: 900 }));
  });

  it('warns beside an event whose webhook was deleted', async () => {
    mockSession();
    mockEvents([{ ...FOLLOW, discord: {} }]);
    network.use(
      http.get('/api/channels/:channelId/discord', () => HttpResponse.json({ channels: [{ id: 7, name: 'stream' }], shareSummary: false, shareQuiet: false, shareWinners: false })),
      http.get('/api/channels/:channelId/discord/deleted', () => HttpResponse.json({ deleted: [7] })),
    );
    renderApp('/channels/00000000-0000-4000-8000-000000000001/events');
    expect(await screen.findByRole('img', { name: 'The webhook of #stream was deleted in Discord: nothing is posted there.' })).toBeTruthy();
  });
});
