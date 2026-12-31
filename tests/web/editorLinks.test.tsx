import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AiHelperResult } from '@runge-bot/contracts/aiHelper';
import type { Command, Event, List, Timer } from '@runge-bot/contracts/channels';
import type { ChannelResource } from '@runge-bot/contracts/events';
import { DESKTOP_BRIDGE_KEY } from '@runge-bot/contracts/desktop';
import { DEFAULT_SETTINGS, findToast, mockPanelEvents, mockSession, mockStatus, network, renderApp, templateValue, writeTemplate } from './helpers';

const OWN = '00000000-0000-4000-8000-000000000001';
const BASE = `/api/channels/${OWN}`;

const command = (id: number, alias: string, response: string): Command => ({
  id, aliases: [alias], definition: { response }, description: '', allowedRoles: ['BASIC'], isSubcommand: false, counter: 0,
});

/** The channel's content, changed by the tests as the AI helper would, and the writes it received. */
const mockContent = () => {
  const content = {
    commands: [command(1, 'one', 'First'), command(2, 'two', 'Second')],
    timers: [
      { name: 'one', intervalMinutes: 10, minChatLines: 0, action: 'First', description: '' },
      { name: 'two', intervalMinutes: 20, minChatLines: 0, action: 'Second', description: '' },
    ] as Timer[],
    events: [
      { sourceType: 'eventsub', eventKey: 'onfollow', action: 'First', description: '' },
      { sourceType: 'eventsub', eventKey: 'onraid', action: 'Second', description: '' },
    ] as Event[],
    lists: [
      { name: 'one', isAvailable: true, expiration: { minutes: 10, action: 'First' }, items: [] },
      { name: 'two', isAvailable: true, expiration: { minutes: 20, action: 'Second' }, items: [] },
    ] as List[],
  };
  const received: { path: string; body: unknown }[] = [];
  network.use(
    http.get(`${BASE}/commands`, () => HttpResponse.json(content.commands)),
    http.get(`${BASE}/commands/:alias/defaults`, () => HttpResponse.json([])),
    http.get(`${BASE}/commands/:alias`, ({ params }) => HttpResponse.json(content.commands.find(({ aliases }) => aliases.includes(String(params.alias))))),
    http.put(`${BASE}/commands/:alias`, async ({ params, request }) => {
      const body = await request.json() as Omit<Command, 'id'>;
      received.push({ path: String(params.alias), body });
      const stored = content.commands.find(({ aliases }) => aliases.includes(String(params.alias)))!;
      Object.assign(stored, body, { aliases: body.aliases.map((alias) => alias.replace(/^!/, '')) });
      return HttpResponse.json(stored);
    }),
    http.get(`${BASE}/timers`, () => HttpResponse.json(content.timers)),
    http.get(`${BASE}/events`, () => HttpResponse.json(content.events)),
    http.get(`${BASE}/lists`, () => HttpResponse.json(content.lists)),
    http.get(`${BASE}/settings`, () => HttpResponse.json({ settings: { ...DEFAULT_SETTINGS, aiUrl: 'http://localhost:1234/v1' }, stored: {}, aiApiKey: false })),
  );
  return { content, received };
};

const mockConversation = (results: Pick<AiHelperResult, 'kind' | 'name' | 'source'>[]) => network.use(
  http.get(`${BASE}/ai-helper`, () => HttpResponse.json({
    messages: [{ id: '1', role: 'assistant', text: 'Done.', results: results.map((result) => ({ ...result, action: 'created' })), confirmations: [] }],
  })),
);

const links = async (name: string) => {
  if (!screen.queryByRole('dialog', { name: 'RungeBot assistant' })) {
    await userEvent.click(await screen.findByRole('button', { name: 'Ask the AI for help' }));
  }
  return within(await screen.findByRole('dialog', { name: 'RungeBot assistant' })).findAllByRole('link', { name });
};

const desktop = () => {
  (window as unknown as Record<string, unknown>)[DESKTOP_BRIDGE_KEY] = {
    onUpdate: () => () => undefined,
    getUpdate: async () => ({ status: 'none' }),
    setUnsavedChanges: async () => undefined,
    onCloseRequested: () => () => undefined,
    setListening: async () => undefined,
    takeListening: async () => null,
    confirmClose: async () => undefined,
  };
};

const settled = async (queryClient: ReturnType<typeof renderApp>['queryClient']) => {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
};

beforeEach(() => {
  mockSession();
  mockStatus();
});

afterEach(() => {
  delete (window as unknown as Record<string, unknown>)[DESKTOP_BRIDGE_KEY];
  sessionStorage.clear();
});

describe('the links of the AI helper', () => {
  const CASES = [
    { kind: 'command', view: 'Open command', label: 'Response', names: ['one', 'two'], source: undefined },
    { kind: 'timer', view: 'Open timer', label: 'Action', names: ['one', 'two'], source: undefined },
    { kind: 'event', view: 'Open event', label: 'Action', names: ['onfollow', 'onraid'], source: 'eventsub' },
    { kind: 'list', view: 'Open list', label: 'Action when an item expires', names: ['one', 'two'], source: undefined },
  ] as const;

  it.each(CASES.flatMap((each) => [{ ...each, app: 'browser' }, { ...each, app: 'desktop' }]))(
    'open one $kind after the other in the $app, without asking about changes nobody made',
    async ({ kind, view, label, names, source, app }) => {
      if (app === 'desktop') desktop();
      mockContent();
      mockConversation(names.map((name) => ({ kind, name, source })));
      const { queryClient } = renderApp(`/channels/${OWN}/variables`);
      for (const [at, text] of [[0, 'First'], [1, 'Second'], [0, 'First'], [1, 'Second']] as const) {
        await userEvent.click((await links(view))[at]!);
        await waitFor(async () => expect(await templateValue(label)).toBe(text));
        await settled(queryClient);
        expect(await templateValue(label)).toBe(text);
        expect(screen.queryByRole('alertdialog')).toBeNull();
      }
    },
  );

  it('open one alert after the other in the overlay', async () => {
    mockContent();
    mockConversation([{ kind: 'alert', name: 'one', source: 'command' }, { kind: 'alert', name: 'onraid', source: 'eventsub' }]);
    network.use(
      http.get(`${BASE}/overlay`, () => HttpResponse.json({ url: 'http://localhost:3000/overlay/token' })),
      http.get(`${BASE}/overlay/settings`, () => HttpResponse.json({ width: 1920, height: 1080 })),
      http.get(`${BASE}/overlay/assets`, () => HttpResponse.json([])),
      http.get(`${BASE}/overlay/catalog`, () => HttpResponse.json([
        { key: 'command:1', trigger: { sourceType: 'command', commandId: 1 }, label: 'one', aliases: ['one'] },
        { key: 'eventsub:onraid', trigger: { sourceType: 'eventsub', eventKey: 'onraid' }, label: 'onraid' },
      ])),
    );
    const { queryClient } = renderApp(`/channels/${OWN}/variables`);
    const selected = () => screen.queryByTestId('overlay-trigger-column')?.querySelector('[aria-pressed="true"], [aria-current="true"], [aria-selected="true"]')?.textContent;
    for (const [at, text] of [[0, /one/], [1, /raid/i], [0, /one/]] as const) {
      await userEvent.click((await links('Open alert'))[at]!);
      await waitFor(() => expect(selected()).toMatch(text));
      await settled(queryClient);
      expect(screen.queryByRole('alertdialog')).toBeNull();
    }
  });

  it('asks about a real change, and opens the other item clean', async () => {
    desktop();
    mockContent();
    mockConversation([{ kind: 'command', name: 'one' }, { kind: 'command', name: 'two' }]);
    renderApp(`/channels/${OWN}/commands/one`);
    await writeTemplate('Response', 'Mine');
    // The page that is already open: nothing is left, so nothing is asked.
    await userEvent.click((await links('Open command'))[0]!);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(await templateValue('Response')).toBe('Mine');

    await userEvent.click((await links('Open command'))[1]!);
    await userEvent.click(await screen.findByRole('button', { name: 'Leave without saving' }));
    await waitFor(async () => expect(await templateValue('Response')).toBe('Second'));
    await userEvent.click((await links('Open command'))[0]!);
    await waitFor(async () => expect(await templateValue('Response')).toBe('First'));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});

describe('an open editor whose item changes elsewhere', () => {
  const change = (events: ReturnType<typeof mockPanelEvents>, resource: ChannelResource) => act(async () => {
    events.send({ type: 'channel.changed', channelId: OWN, resource });
  });

  it.each([
    ['commands', 'commands/one', 'Response'],
    ['timers', 'timers/one', 'Action'],
    ['events', 'events/eventsub/onfollow', 'Action'],
    ['lists', 'lists/one', 'Action when an item expires'],
  ] as const)('shows the new %s, which is not a change of the person', async (resource, path, label) => {
    desktop();
    const { content } = mockContent();
    const events = mockPanelEvents();
    const { history } = renderApp(`/channels/${OWN}/${path}`);
    expect(await templateValue(label)).toBe('First');
    await waitFor(() => expect(events.clients).toHaveLength(1));
    content.commands[0]!.definition = { response: 'From the AI' };
    content.timers[0]!.action = 'From the AI';
    content.events[0]!.action = 'From the AI';
    (content.lists[0]!.expiration as { action: string }).action = 'From the AI';
    await change(events, resource);
    await waitFor(async () => expect(await templateValue(label)).toBe('From the AI'));

    await act(async () => { history.push(`/channels/${OWN}/variables`); });
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('fills the editor of an event that gets its action meanwhile', async () => {
    const { content } = mockContent();
    const [follow] = content.events.splice(0, 1);
    const events = mockPanelEvents();
    renderApp(`/channels/${OWN}/events/eventsub/onfollow`);
    expect(await templateValue('Action')).not.toBe('First');
    await waitFor(() => expect(events.clients).toHaveLength(1));
    content.events.push(follow!);
    await change(events, 'events');
    await waitFor(async () => expect(await templateValue('Action')).toBe('First'));
  });

  it('keeps what the person is writing, and takes the rest', async () => {
    const { content } = mockContent();
    const events = mockPanelEvents();
    renderApp(`/channels/${OWN}/commands/one`);
    await writeTemplate('Response', 'Mine');
    await waitFor(() => expect(events.clients).toHaveLength(1));
    content.commands[0]!.definition = { response: 'From the AI' };
    content.commands[0]!.description = 'New description';
    await change(events, 'commands');
    await waitFor(() => expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Description' }).value).toBe('New description'));
    expect(await templateValue('Response')).toBe('Mine');
  });
});

describe('the changes of a command', () => {
  it('are asked about again when they come after a save', async () => {
    mockContent();
    const { history, queryClient } = renderApp(`/channels/${OWN}/commands/one`);
    await writeTemplate('Response', 'Saved');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await findToast('Command !one saved');
    await settled(queryClient);
    await writeTemplate('Response', 'Not saved');
    await act(async () => { history.push(`/channels/${OWN}/variables`); });
    expect(await screen.findByRole('alertdialog', { name: 'Leave without saving?' })).toBeTruthy();
  });

  it('are not its line breaks', async () => {
    const { content } = mockContent();
    content.commands[0]!.definition = { response: 'One\r\nTwo' };
    const { history } = renderApp(`/channels/${OWN}/commands/one`);
    expect(await templateValue('Response')).toBe('One\nTwo');
    await act(async () => { history.push(`/channels/${OWN}/variables`); });
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy();
  });

  it('come back as a draft on desktop only while the command is the same', async () => {
    desktop();
    const { content } = mockContent();
    const open = renderApp(`/channels/${OWN}/commands/one`);
    await writeTemplate('Response', 'Mine');
    open.unmount();
    renderApp(`/channels/${OWN}/commands/one`);
    expect(await templateValue('Response')).toBe('Mine');
    cleanup();
    content.commands[0]!.definition = { response: 'From the AI' };
    renderApp(`/channels/${OWN}/commands/one`);
    expect(await templateValue('Response')).toBe('From the AI');
  });
});
