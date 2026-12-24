import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { EVENTSUB_EVENT_KEYS } from '@runge-bot/contracts/channels';
import { DEFAULT_SETTINGS, mockSession, mockStatus, network, renderApp, templateValue, writeTemplate } from './helpers';

const CHANNEL = '00000000-0000-4000-8000-000000000001';
const HELP = 'Need a hand?';

const event = (eventKey: string) => ({ sourceType: 'eventsub', eventKey, action: 'Hi', description: '' });
const mockLists = (resources: Record<string, unknown[]> = {}) => network.use(
  ...['commands', 'reactions', 'events', 'timers', 'lists'].map((resource) => (
    http.get(`/api/channels/:id/${resource}`, () => HttpResponse.json(resources[resource] ?? []))
  )),
  http.get('/api/channels/:id/settings', () => HttpResponse.json({ settings: DEFAULT_SETTINGS, stored: {}, aiApiKey: false })),
);

const seen = (resource: string, how: 'created' | 'guide_dismissed') => localStorage.setItem(`runge_bot_manual_${resource}_${how}:${CHANNEL}`, '1');
const open = async (path: string, heading: string) => {
  const app = renderApp(`/channels/${CHANNEL}/${path}`);
  await screen.findByRole('heading', { level: 1, name: heading });
  return app;
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  mockSession();
  mockStatus();
  mockLists();
});

describe('the button that opens a guide again', () => {
  it.each([
    ['commands', 'Commands', '/commands/new', 'created'],
    ['reactions', 'Reactions', '/reactions/new', 'guide_dismissed'],
    ['events', 'Events', '/events/eventsub/', 'created'],
    ['timers', 'Timers', '/timers/new', 'guide_dismissed'],
  ] as const)('goes from %s to its editor with the guide, though it was finished or skipped', async (resource, heading, address, how) => {
    seen(resource, how);
    const { history } = await open(resource, heading);
    await userEvent.click(await screen.findByRole('link', { name: HELP }));
    expect(await screen.findByText('STEP BY STEP · 1 OF 4')).toBeTruthy();
    expect(history.location.pathname).toContain(address);
    expect(screen.queryByText(/FIRST TIME/)).toBeNull();
  });

  it('cannot move the frame of the panel: only the page scrolls', async () => {
    await open('commands', 'Commands');
    const page = screen.getByTestId('page-scroll');
    // Where what is placed inside is measured from: otherwise it would make the frame taller than the screen.
    expect(page.className).toContain('relative');
    expect(page.className).toContain('overflow-y-auto');
    // scrollIntoView and the focus scroll what is hidden too, and then the header is out of reach.
    for (let frame = page.parentElement; frame; frame = frame.parentElement) expect(frame.className).not.toContain('overflow-hidden');
    expect(document.querySelector('.h-dvh.overflow-clip')?.className).toContain('relative');
  });

  it('opens it once: the next new command has no guide', async () => {
    seen('commands', 'created');
    const { history } = await open('commands', 'Commands');
    await userEvent.click(await screen.findByRole('link', { name: HELP }));
    await screen.findByText('STEP BY STEP · 1 OF 4');
    history.back();
    await screen.findByRole('heading', { level: 1, name: 'Commands' });
    await userEvent.click((await screen.findAllByRole('link', { name: 'New command' }))[0]!);
    await screen.findByLabelText('Response');
    expect(screen.queryByText(/OF 4/)).toBeNull();
  });

  it('keeps what the person typed and gives an example only to the empty fields', async () => {
    seen('commands', 'created');
    await open('commands/new', 'New command');
    await writeTemplate('Response', 'My own answer');
    await userEvent.click(screen.getByRole('button', { name: HELP }));
    expect(await screen.findByText('STEP BY STEP · 1 OF 4')).toBeTruthy();
    expect(await templateValue('Response')).toBe('My own answer');
    expect(screen.getByDisplayValue('!hello')).toBeTruthy();
  });

  it('starts from the first step each time, and leaves the text when it is closed', async () => {
    seen('timers', 'created');
    await open('timers/new', 'New timer');
    await userEvent.click(screen.getByRole('button', { name: HELP }));
    await userEvent.click(await screen.findByRole('button', { name: 'Next' }));
    expect(screen.getByText('STEP BY STEP · 2 OF 4')).toBeTruthy();
    const text = await templateValue('Action');
    expect(text).toContain('Hi, chat!');
    await userEvent.click(screen.getByRole('button', { name: 'Skip guide' }));
    expect(screen.queryByText(/OF 4/)).toBeNull();
    expect(await templateValue('Action')).toBe(text);
    await userEvent.click(screen.getByRole('button', { name: HELP }));
    expect(await screen.findByText('STEP BY STEP · 1 OF 4')).toBeTruthy();
  });

  it('leads to the first event without an action, or to a new reward when they all have one', async () => {
    mockLists({ events: [event(EVENTSUB_EVENT_KEYS[0])] });
    const first = await open('events', 'Events');
    await waitFor(() => expect(screen.getByRole('link', { name: HELP }).getAttribute('href')).toBe(`/channels/${CHANNEL}/events/eventsub/${EVENTSUB_EVENT_KEYS[1]}`));
    first.unmount();
    mockLists({ events: EVENTSUB_EVENT_KEYS.map(event) });
    await open('events', 'Events');
    await screen.findByRole('region', { name: 'Twitch events' });
    expect(screen.getByRole('link', { name: HELP }).getAttribute('href')).toBe(`/channels/${CHANNEL}/events/new`);
  });

  it('does not offer it in an event that already has an action', async () => {
    mockLists({ events: [event('onfollow')] });
    await open('events/eventsub/onfollow', 'Follow');
    await screen.findByLabelText('Description');
    expect(screen.queryByRole('button', { name: HELP })).toBeNull();
  });

  it('opens the guides of the lists and the AI in their own page', async () => {
    seen('lists', 'created');
    const lists = await open('lists', 'Lists');
    await userEvent.click(screen.getByRole('button', { name: HELP }));
    expect(await screen.findByText('STEP BY STEP · 1 OF 2')).toBeTruthy();
    // Writing in the field starts the guide by itself the first time: it is not one now.
    await userEvent.click(screen.getByLabelText('New list'));
    expect(screen.getByText('STEP BY STEP · 1 OF 2')).toBeTruthy();
    lists.unmount();
    seen('ai', 'guide_dismissed');
    renderApp(`/channels/${CHANNEL}/ai`);
    await screen.findByLabelText('Server URL');
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: HELP }));
    expect(within(await screen.findByRole('dialog')).getByText('STEP BY STEP · 1 OF 9')).toBeTruthy();
  });
});
