import { act, cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Command } from '@runge-bot/contracts/channels';
import { DESKTOP_BRIDGE_KEY } from '@runge-bot/contracts/desktop';
import { twitchPreset } from '../../apps/web/src/content/commands/twitchPresets';
import { chooseOption, findToast, mockPanelEvents, mockSession, network, renderApp, templateValue, writeTemplate } from './helpers';

const HOLA: Command = {
  id: 1, aliases: ['hola', 'hi'], definition: { response: 'Hola {user}' }, description: 'Saluda', allowedRoles: ['BASIC'], isSubcommand: false, counter: 0,
};
const RANGO: Command = {
  id: 2,
  aliases: ['rango'],
  definition: {
    response: 'Rango: {result.tier}',
    request: { method: 'GET', url: 'https://api.test/rank', headers: { Authorization: 'Bearer {API_KEY}' }, error: 'No anda' },
  },
  description: '',
  allowedRoles: ['VIP', 'MOD'],
  isSubcommand: true, counter: 0,
};

/** The commands API of channel 1 over an in-memory list; returns what it received. */
const mockCommands = (initial: Command[] = [HOLA, RANGO]) => {
  let commands = initial.map((command) => structuredClone(command));
  const received: Array<{ method: string; path: string; body?: unknown }> = [];
  const find = (alias: string) => commands.find((command) => command.aliases.includes(alias));
  network.use(
    http.get('/api/channels/00000000-0000-4000-8000-000000000001/commands', () => HttpResponse.json(commands)),
    http.get('/api/channels/00000000-0000-4000-8000-000000000001/commands/:alias/defaults', () => HttpResponse.json([])),
    http.get('/api/channels/00000000-0000-4000-8000-000000000001/commands/:alias', ({ params }) => {
      const command = find(String(params.alias));
      return command ? HttpResponse.json(command) : HttpResponse.json({ message: 'Command not found.' }, { status: 404 });
    }),
    http.post('/api/channels/00000000-0000-4000-8000-000000000001/commands', async ({ request }) => {
      const body = await request.json() as Partial<Omit<Command, 'id'>> & Pick<Command, 'aliases' | 'definition'>;
      received.push({ method: 'POST', path: '/commands', body });
      const created = { description: '', allowedRoles: ['BASIC'], isSubcommand: false, counter: 0, ...body, id: 9, aliases: body.aliases.map((alias) => alias.replace(/^!/, '')) };
      commands.push(created);
      return HttpResponse.json(created, { status: 201 });
    }),
    http.put('/api/channels/00000000-0000-4000-8000-000000000001/commands/:alias', async ({ params, request }) => {
      const body = await request.json() as Omit<Command, 'id'>;
      received.push({ method: 'PUT', path: `/commands/${String(params.alias)}`, body });
      if (body.definition.response.includes('{broken')) return HttpResponse.json({ message: 'Unclosed {.' }, { status: 400 });
      const current = find(String(params.alias))!;
      Object.assign(current, body, { aliases: body.aliases.map((alias) => alias.replace(/^!/, '')) });
      return HttpResponse.json(current);
    }),
    http.delete('/api/channels/00000000-0000-4000-8000-000000000001/commands/:alias', ({ params }) => {
      const alias = String(params.alias);
      received.push({ method: 'DELETE', path: `/commands/${alias}` });
      commands = commands
        .map((command) => ({ ...command, aliases: command.aliases.filter((each) => each !== alias) }))
        .filter((command) => command.aliases.length > 0);
      return HttpResponse.json({ alias, valueDeleted: true });
    }),
  );
  return { received, set: (next: Command[]) => { commands = next; } };
};

const rows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1).map((row) => (row as HTMLTableRowElement).cells[0].textContent);

afterEach(() => vi.restoreAllMocks());

afterEach(() => {
  delete (window as unknown as Record<string, unknown>)[DESKTOP_BRIDGE_KEY];
  sessionStorage.clear();
});

describe('commands', () => {
  it('warns about a command that posts in a Discord channel that is not connected', async () => {
    mockSession();
    const posting = (command: Command, channelName: string): Command => ({ ...command, definition: { ...command.definition, discord: { channelName } } });
    mockCommands([posting(HOLA, 'clips'), posting(RANGO, 'STREAM')]);
    network.use(
      http.get('/api/channels/:channelId/discord', () => HttpResponse.json({ channels: [{ id: 5, name: 'stream' }], shareSummary: false, shareQuiet: false, shareWinners: false })),
    );
    renderApp('/channels/00000000-0000-4000-8000-000000000001/commands');
    expect(await screen.findByRole('img', { name: 'The #clips channel is not connected: nothing is posted in Discord.' })).toBeTruthy();
    expect(screen.getAllByRole('img', { name: /not connected/ })).toHaveLength(1);
  });

  it('inserts the real variable with a button, shows how it reads, and corrects a mistake', async () => {
    mockSession();
    mockCommands();
    network.use(http.post('/api/channels/:id/templates/preview', async ({ request }) => {
      const { text } = await request.json() as { text: string };
      return HttpResponse.json(text.includes('(1-100)')
        ? { preview: null, problem: { code: 'random', name: '' }, fix: '{random=(1, 100)}' }
        : { preview: 'Hola Lunita', problem: null, fix: null });
    }));
    renderApp('/channels/00000000-0000-4000-8000-000000000001/commands/new');
    await writeTemplate('Response', '{random=(1-100)}');
    await userEvent.click(await screen.findByRole('button', { name: 'Fix it' }));
    await waitFor(async () => expect(await templateValue('Response')).toBe('{random=(1, 100)}'));
    await screen.findByText('Hola Lunita');
    await userEvent.click(screen.getByRole('button', { name: 'User' }));
    expect(await templateValue('Response')).toContain('{USER.displayName}');
  });

  it('asks before leaving a changed command and discards its draft on confirmation', async () => {
    mockSession();
    mockCommands();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/commands/new');
    const aliases = await screen.findByRole('textbox', { name: 'Aliases' });
    await userEvent.type(aliases, 'draft');
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Panel' })).getByRole('link', { name: 'Commands' }));
    expect(await screen.findByRole('alertdialog', { name: 'Leave without saving?' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByRole('textbox', { name: 'Aliases' })).toBeTruthy();

    await userEvent.click(within(screen.getByRole('navigation', { name: 'Panel' })).getByRole('link', { name: 'Commands' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Leave without saving' }));
    await screen.findByRole('heading', { level: 1, name: 'Commands' });
    expect(sessionStorage.getItem('command-draft:/channels/00000000-0000-4000-8000-000000000001/commands/new')).toBeNull();
  });

  it('warns on closing the browser tab only while the command has unsaved changes', async () => {
    mockSession();
    mockCommands();
    const { history } = renderApp('/channels/00000000-0000-4000-8000-000000000001/commands/new');
    const aliases = await screen.findByRole('textbox', { name: 'Aliases' });
    // The browser history blocks beforeunload when a blocker says so, by this rule; the tests' memory history has none.
    const unload = () => history._getBlockers().some(({ enableBeforeUnload }) => (
      typeof enableBeforeUnload === 'function' ? enableBeforeUnload() : enableBeforeUnload ?? true
    ));
    expect(unload()).toBe(false);
    await userEvent.type(aliases, 'draft');
    expect(unload()).toBe(true);
  });

  it('asks before the desktop window closes with unsaved changes, and closes it on confirmation', async () => {
    mockSession();
    mockCommands();
    let requestClose = () => undefined as void;
    const bridge = {
      onUpdate: () => () => undefined,
      getUpdate: async () => ({ status: 'none' }),
      setUnsavedChanges: vi.fn(async () => undefined),
      onCloseRequested: (listener: () => void) => { requestClose = listener; return () => undefined; },
      setListening: async () => undefined,
      takeListening: async () => null,
      confirmClose: vi.fn(async () => undefined),
    };
    (window as unknown as Record<string, unknown>)[DESKTOP_BRIDGE_KEY] = bridge;
    renderApp('/channels/00000000-0000-4000-8000-000000000001/commands/new');
    const aliases = await screen.findByRole('textbox', { name: 'Aliases' });
    expect(bridge.setUnsavedChanges).not.toHaveBeenCalled();
    await userEvent.type(aliases, 'draft');
    expect(bridge.setUnsavedChanges).toHaveBeenLastCalledWith(true);

    act(() => requestClose());
    expect(await screen.findByRole('alertdialog', { name: 'Leave without saving?' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(bridge.confirmClose).not.toHaveBeenCalled();

    act(() => requestClose());
    await userEvent.click(await screen.findByRole('button', { name: 'Leave without saving' }));
    expect(bridge.confirmClose).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem('command-draft:/channels/00000000-0000-4000-8000-000000000001/commands/new')).toBeNull();

    await userEvent.clear(aliases);
    expect(bridge.setUnsavedChanges).toHaveBeenLastCalledWith(false);
  });

  it('downloads one command export archive, the file the import reads', async () => {
    mockSession();
    mockCommands();
    const archive = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
    network.use(http.get('/api/channels/00000000-0000-4000-8000-000000000001/export/commands/hola', () => new HttpResponse(archive, {
      headers: { 'Content-Type': 'application/zip' },
    })));
    const clicked: HTMLAnchorElement[] = [];
    const blobs: Blob[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicked.push(this); });
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => { blobs.push(blob as Blob); return 'blob:command'; });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    renderApp('/channels/00000000-0000-4000-8000-000000000001/commands');

    await userEvent.click(await screen.findByRole('button', { name: 'Export !hola' }));

    await waitFor(() => expect(clicked).toHaveLength(1));
    expect(clicked[0]!.download).toBe('runge-bot-hola.zip');
    expect(new Uint8Array(await blobs[0]!.arrayBuffer())).toEqual(archive);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:command');
  });

  it('shows why a command export failed', async () => {
    mockSession();
    mockCommands();
    network.use(http.get('/api/channels/00000000-0000-4000-8000-000000000001/export/commands/hola', () => HttpResponse.json(
      { message: 'Command !hola was not found.' }, { status: 404 },
    )));
    renderApp('/channels/00000000-0000-4000-8000-000000000001/commands');
    await userEvent.click(await screen.findByRole('button', { name: 'Export !hola' }));
    expect(await findToast('!hola was not found. It may have been deleted.')).toBeTruthy();
  });

  it('lists the commands, subcommands included, and filters them', async () => {
    mockSession();
    mockCommands();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/commands');
    expect(await screen.findByRole('heading', { level: 1, name: 'Commands' })).toBeTruthy();
    await waitFor(() => expect(rows()).toEqual(['!hola, !hi', '!rango Subcommand']));
    expect(screen.getByRole('link', { name: 'Commands' }).getAttribute('aria-current')).toBe('page');

    await userEvent.type(screen.getByLabelText('Search'), '!hi');
    expect(rows()).toEqual(['!hola, !hi']);
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect((screen.getByLabelText('Search') as HTMLInputElement).value).toBe('');
    expect(rows()).toEqual(['!hola, !hi', '!rango Subcommand']);
    await userEvent.type(screen.getByLabelText('Search'), 'nada');
    expect(screen.getByText('No command matches the search and filters.')).toBeTruthy();
  });

  it('always lists the subcommands last, keeping the order of each group', async () => {
    const CHAU: Command = { ...HOLA, id: 3, aliases: ['chau'], isSubcommand: false, counter: 0 };
    const SUB: Command = { ...RANGO, id: 4, aliases: ['sub'] };
    mockSession();
    mockCommands([RANGO, HOLA, SUB, CHAU]);
    renderApp('/channels/00000000-0000-4000-8000-000000000001/commands');
    await waitFor(() => expect(rows()).toEqual(['!hola, !hi', '!chau', '!rango Subcommand', '!sub Subcommand']));
  });

  it('filters by endpoint, role, and type, and clears the filters', async () => {
    const MOD: Command = { ...HOLA, id: 3, aliases: ['mod'], allowedRoles: ['MOD'] };
    mockSession();
    mockCommands([HOLA, RANGO, MOD]);
    renderApp('/channels/00000000-0000-4000-8000-000000000001/commands');
    await waitFor(() => expect(rows()).toEqual(['!hola, !hi', '!mod', '!rango Subcommand']));
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();

    await chooseOption('Endpoint', 'Calls an endpoint');
    expect(rows()).toEqual(['!rango Subcommand']);
    await chooseOption('Endpoint', 'No endpoint');
    expect(rows()).toEqual(['!hola, !hi', '!mod']);

    await chooseOption('Who can use it', 'Moderators');
    expect(rows()).toEqual(['!mod']);

    await chooseOption('Type', 'Subcommands');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getByText('No command matches the search and filters.')).toBeTruthy();

    await userEvent.type(screen.getByLabelText('Search'), '!hi');
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(rows()).toEqual(['!hola, !hi', '!mod', '!rango Subcommand']);
    expect((screen.getByLabelText('Search') as HTMLInputElement).value).toBe('');
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();

    await userEvent.type(screen.getByLabelText('Search'), '!hi');
    expect(rows()).toEqual(['!hola, !hi']);
    expect(screen.getByRole('button', { name: 'Clear filters' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(rows()).toEqual(['!hola, !hi', '!mod', '!rango Subcommand']);
    expect((screen.getByLabelText('Search') as HTMLInputElement).value).toBe('');
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
  });

  it('shows the endpoint, headers, body, and arguments of a command in its details', async () => {
    mockSession();
    const request = { ...RANGO.definition.request, method: 'POST', body: { city: '{args}' } };
    mockCommands([HOLA, { ...RANGO, definition: { ...RANGO.definition, request, optionalArguments: ['region'], argumentSeparator: ',' } }]);
    renderApp('/channels/00000000-0000-4000-8000-000000000001/commands');
    const toggle = await screen.findByRole('button', { name: 'Details of !rango' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('row', { name: 'Details of !rango' })).toBeNull();

    await userEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const details = screen.getByRole('row', { name: 'Details of !rango' });
    expect(within(details).getByText('https://api.test/rank')).toBeTruthy();
    expect(within(details).getByText('POST')).toBeTruthy();
    expect(within(details).getByText('Authorization:')).toBeTruthy();
    expect(within(details).getByText('Bearer {API_KEY}')).toBeTruthy();
    expect(within(details).getByText('No anda')).toBeTruthy();
    expect(within(details).getByText(/"city": "\{args\}"/).textContent).toBe('{\n  "city": "{args}"\n}');
    expect(within(details).getByText('region')).toBeTruthy();
    expect(within(details).getByText(',')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Details of !hola' }));
    const plain = screen.getByRole('row', { name: 'Details of !hola, !hi' });
    expect(within(plain).queryByText('Endpoint')).toBeNull();
    expect(within(plain).getByText('/')).toBeTruthy();
  });

  it('says when there are none', async () => {
    mockSession();
    mockCommands([]);
    renderApp('/channels/00000000-0000-4000-8000-000000000001/commands');
    expect(await screen.findByText(/No commands yet/)).toBeTruthy();
  });

  it('spotlights the open variables and functions panel without adding a guide step', async () => {
    mockSession();
    mockPanelEvents();
    mockCommands([]);
    network.use(http.get('/api/channels/00000000-0000-4000-8000-000000000001/lists', () => HttpResponse.json([])));
    renderApp('/channels/00000000-0000-4000-8000-000000000001/commands');

    await userEvent.click(await screen.findByRole('link', { name: 'New command' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Next' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Next' }));
    expect(await screen.findByText(/3 OF 4/)).toBeTruthy();
    await userEvent.click(await screen.findByRole('button', { name: 'Variables and functions' }));

    const panel = await screen.findByRole('dialog', { name: 'Variables and functions' });
    expect(panel.getAttribute('data-first-create')).toBe('commands-variablesPanel');
    expect(screen.getByText(/3 OF 4/)).toBeTruthy();
    expect(screen.queryByText(/4 OF 5/)).toBeNull();
  });

  it('brings each step of the first-create guide into view, for the screens where the form does not fit', async () => {
    mockSession();
    mockPanelEvents();
    mockCommands([]);
    const scrolled: Array<string | undefined> = [];
    vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(function (this: HTMLElement) { scrolled.push(this.dataset.firstCreate); });
    renderApp('/channels/00000000-0000-4000-8000-000000000001/commands');
    await userEvent.click(await screen.findByRole('link', { name: 'New command' }));
    await waitFor(() => expect(scrolled.at(-1)).toBe('commands-name'));
    for (const step of ['reply', 'variables', 'save']) {
      await userEvent.click(screen.getByRole('button', { name: 'Next' }));
      await waitFor(() => expect(scrolled.at(-1)).toBe(`commands-${step}`));
    }
  });

  it('does not show the first-create guide again after skipping it', async () => {
    mockSession();
    mockCommands([]);
    const { history } = renderApp('/channels/00000000-0000-4000-8000-000000000001/commands');
    await userEvent.click(await screen.findByRole('link', { name: 'New command' }));
    expect(await screen.findByText(/FIRST TIME/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Skip guide' }));
    expect(screen.queryByText(/FIRST TIME/)).toBeNull();

    await act(async () => { await history.back(); });
    await userEvent.click((await screen.findAllByRole('link', { name: 'New command' })).at(-1)!);
    await screen.findByLabelText('Response');
    expect(screen.queryByText(/FIRST TIME/)).toBeNull();
  });

  it('does not show the first-create guide again after finishing it', async () => {
    mockSession();
    mockCommands([]);
    const { history } = renderApp('/channels/00000000-0000-4000-8000-000000000001/commands');
    await userEvent.click(await screen.findByRole('link', { name: 'New command' }));
    for (let step = 0; step < 3; step++) await userEvent.click(await screen.findByRole('button', { name: 'Next' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Finish guide' }));
    expect(screen.queryByText(/FIRST TIME/)).toBeNull();

    await act(async () => { await history.back(); });
    await userEvent.click((await screen.findAllByRole('link', { name: 'New command' })).at(-1)!);
    await screen.findByLabelText('Response');
    expect(screen.queryByText(/FIRST TIME/)).toBeNull();
  });

  it('creates a command with a request, filters the list, and opens its detail from the toast', async () => {
    mockSession();
    const api = mockCommands();
    const { history } = renderApp('/channels/00000000-0000-4000-8000-000000000001/commands');
    await userEvent.click(await screen.findByRole('link', { name: 'New command' }));
    await screen.findByRole('heading', { level: 1, name: 'New command' });

    await userEvent.clear(screen.getByLabelText('Aliases'));
    await userEvent.type(screen.getByLabelText('Aliases'), '!clima !tiempo');
    await writeTemplate('Response', 'Hace {result.temp}');
    const roles = within(screen.getByRole('group', { name: 'Who can use it' }));
    const broadcaster = roles.getByRole('checkbox', { name: 'Broadcaster' }) as HTMLInputElement;
    const everyone = roles.getByRole('checkbox', { name: 'Everyone' }) as HTMLInputElement;
    expect([broadcaster.checked, broadcaster.disabled, everyone.checked]).toEqual([false, false, true]);
    expect(screen.getByText('Anyone in the chat.')).toBeTruthy();
    await userEvent.click(broadcaster);
    expect(screen.getByText('Only the broadcaster.')).toBeTruthy();
    expect([broadcaster.checked, everyone.checked]).toEqual([true, false]);
    await userEvent.click(roles.getByRole('checkbox', { name: 'VIPs' }));
    expect([broadcaster.checked, (roles.getByRole('checkbox', { name: 'VIPs' }) as HTMLInputElement).checked, everyone.checked])
      .toEqual([true, true, false]);
    await userEvent.click(everyone);
    expect([broadcaster.checked, everyone.checked]).toEqual([false, true]);
    expect(['VIPs', 'Subscribers', 'Moderators', 'The bot'].map((name) => (roles.getByRole('checkbox', { name }) as HTMLInputElement).checked))
      .toEqual([false, false, false, false]);
    await userEvent.click(everyone);
    for (const name of ['VIPs', 'Subscribers', 'Moderators', 'The bot']) await userEvent.click(roles.getByRole('checkbox', { name }));
    expect([broadcaster.checked, everyone.checked]).toEqual([false, true]);
    expect(['VIPs', 'Subscribers', 'Moderators', 'The bot'].map((name) => (roles.getByRole('checkbox', { name }) as HTMLInputElement).checked))
      .toEqual([false, false, false, false]);
    await userEvent.click(everyone);
    await userEvent.click(roles.getByRole('checkbox', { name: 'Subscribers' }));
    await userEvent.click(roles.getByRole('checkbox', { name: 'Moderators' }));
    await userEvent.type(screen.getByLabelText('Wait (seconds)'), '30');
    await userEvent.click(screen.getByRole('button', { name: /^Advanced/ }));
    await userEvent.click(screen.getByLabelText('Call an API before answering'));
    await chooseOption('Method', 'POST');
    await writeTemplate('URL', 'https://api.test/clima');
    await userEvent.click(screen.getByRole('button', { name: 'Add header' }));
    await userEvent.type(screen.getByLabelText('Header 1 name'), 'Client-Id');
    await writeTemplate('Header 1 value', '{TWITCH_APP_CLIENT_ID}');
    await writeTemplate('Body (JSON)', 'nope');
    await writeTemplate('Message when the request fails', 'Sin clima');
    await userEvent.click(screen.getByRole('button', { name: 'Create command' }));
    const notifications = screen.getByRole('region', { name: 'Notifications' });
    expect(within(notifications).getByText('Could not create command: The request body is not valid JSON.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    await userEvent.click(within(notifications).getByRole('button', { name: 'Close notification' }));
    expect(within(notifications).queryByRole('listitem')).toBeNull();
    expect(api.received).toEqual([]);
    await writeTemplate('Body (JSON)', '{"city": "{args}"}');
    await userEvent.click(screen.getByRole('button', { name: 'Create command' }));
    await waitFor(() => expect(history.location.pathname).toBe('/channels/00000000-0000-4000-8000-000000000001/commands'));
    expect(api.received).toEqual([{
      method: 'POST',
      path: '/commands',
      body: {
        aliases: ['!clima', '!tiempo'],
        description: '',
        allowedRoles: ['SUBSCRIPTOR', 'MOD'],
        isSubcommand: false,
        definition: {
          response: 'Hace {result.temp}',
          cooldownSeconds: 30,
          request: { method: 'POST', url: 'https://api.test/clima', headers: { 'Client-Id': '{TWITCH_APP_CLIENT_ID}' }, body: { city: '{args}' }, error: 'Sin clima' },
        },
      },
    }]);
    expect((await screen.findByLabelText('Search') as HTMLInputElement).value).toBe('!clima');
    await waitFor(() => expect(rows()).toEqual(['!clima, !tiempo']));

    const toastRegion = screen.getByRole('region', { name: 'Notifications' });
    const toastLink = within(toastRegion).getByRole('link', { name: /Command !clima added/ });
    await userEvent.click(toastLink);
    await waitFor(() => expect(history.location.pathname).toBe('/channels/00000000-0000-4000-8000-000000000001/commands/clima'));
    expect(await screen.findByRole('heading', { level: 1, name: '!clima, !tiempo' })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Notifications' })).queryByRole('listitem')).toBeNull();
  });

  it('navigates to #defaultvalues and scrolls to default values from the command toast action', async () => {
    mockSession();
    mockCommands();
    const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => undefined);
    const { history } = renderApp('/channels/00000000-0000-4000-8000-000000000001/commands/new');
    await screen.findByRole('heading', { level: 1, name: 'New command' });

    await userEvent.type(screen.getByLabelText('Aliases'), '!clima');
    await writeTemplate('Response', 'Soleado en {ciudad}');
    await userEvent.click(screen.getByRole('button', { name: 'Create command' }));
    await waitFor(() => expect(history.location.pathname).toBe('/channels/00000000-0000-4000-8000-000000000001/commands'));

    const toastRegion = await screen.findByRole('region', { name: 'Notifications' });
    await userEvent.click(within(toastRegion).getByRole('link', { name: 'Set default values' }));
    await waitFor(() => {
      expect(history.location.pathname).toBe('/channels/00000000-0000-4000-8000-000000000001/commands/clima');
      expect(history.location.hash.replace(/^#/, '')).toBe('defaultvalues');
    });
    const defaultsCard = await screen.findByRole('region', { name: 'Default values' });
    expect(defaultsCard.id).toBe('defaultvalues');
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
  });

  describe('Twitch presets', () => {
    const openPresets = async () => {
      renderApp('/channels/00000000-0000-4000-8000-000000000001/commands/new');
      await userEvent.click(await screen.findByRole('button', { name: /Use a Twitch preset/ }));
      return screen.findByRole('dialog', { name: 'Twitch presets' });
    };
    const value = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;

    it('fills in the form, and creates the subcommand with the command', async () => {
      mockSession();
      const api = mockCommands();
      const dialog = await openPresets();
      await userEvent.type(within(dialog).getByLabelText('Search presets'), 'category');
      await userEvent.click(within(dialog).getByRole('button', { name: /^!game !category/ }));

      expect(screen.queryByRole('dialog', { name: 'Twitch presets' })).toBeNull();
      expect(value('Aliases')).toBe('!game !category');
      expect(await templateValue('URL')).toBe('https://api.twitch.tv/helix/channels?broadcaster_id={TWITCH_BROADCASTER_ID}');
      expect([value('Header 1 name'), await templateValue('Header 1 value')]).toEqual(['Authorization', 'Bearer {TWITCH_USER_ACCESS_TOKEN}']);
      expect([value('Header 2 name'), await templateValue('Header 2 value')]).toEqual(['Client-Id', '{TWITCH_APP_CLIENT_ID}']);
      expect((screen.getByRole('checkbox', { name: 'Moderators' }) as HTMLInputElement).checked).toBe(true);
      expect(screen.getByText(/It uses !gameid/)).toBeTruthy();

      await userEvent.click(screen.getByRole('button', { name: 'Create command' }));
      await waitFor(() => expect(api.received).toHaveLength(2));
      expect(api.received[0]!.body).toMatchObject({ aliases: ['gameid'], isSubcommand: true });
      expect(api.received[1]!.body).toMatchObject({ aliases: ['!game', '!category'], allowedRoles: ['MOD'], definition: { request: { body: { game_id: '{command=(!gameid {game})}' } } } });
    });

    it('changes the language of the presets only', async () => {
      mockSession();
      mockCommands();
      const dialog = await openPresets();
      await chooseOption('Language of the presets', 'Español');
      await userEvent.click(within(dialog).getByRole('button', { name: /^!titulo/ }));
      expect(value('Aliases')).toBe('!titulo');
      expect(value('Description')).toBe('Cambia el título del stream.');
      expect(screen.getByRole('heading', { level: 1, name: 'New command' })).toBeTruthy();
    });

    it('filters by group and says when none matches', async () => {
      mockSession();
      mockCommands();
      const dialog = await openPresets();
      await userEvent.click(within(dialog).getByRole('button', { name: 'Moderation' }));
      expect(within(dialog).getByRole('button', { name: /^!timeout/ })).toBeTruthy();
      expect(within(dialog).queryByRole('button', { name: /^!title/ })).toBeNull();
      await userEvent.type(within(dialog).getByLabelText('Search presets'), '!title');
      expect(within(dialog).getByText('No preset matches the search.')).toBeTruthy();
    });

    it('reuses the same subcommand, and renames it when another command has its name', async () => {
      const { subcommands: [userId] } = twitchPreset('en', 'vip');
      const stored: Command = { id: 5, aliases: ['userid'], description: '', allowedRoles: ['BASIC'], isSubcommand: true, counter: 0, definition: userId!.definition };
      mockSession();
      const api = mockCommands([stored]);
      let dialog = await openPresets();
      await userEvent.click(within(dialog).getByRole('button', { name: /^!vip /i }));
      await userEvent.click(screen.getByRole('button', { name: 'Create command' }));
      await waitFor(() => expect(api.received).toHaveLength(1));
      expect(api.received[0]!.body).toMatchObject({ aliases: ['!vip'], allowedRoles: [] });

      cleanup();
      api.received.length = 0;
      api.set([{ ...HOLA, aliases: ['userid'] }]);
      dialog = await openPresets();
      await userEvent.click(within(dialog).getByRole('button', { name: /^!vip /i }));
      expect(await templateValue('URL')).toContain('user_id={command=(!userid2 {user})}');
      await userEvent.click(screen.getByRole('button', { name: 'Create command' }));
      await waitFor(() => expect(api.received).toHaveLength(2));
      expect(api.received[0]!.body).toMatchObject({ aliases: ['userid2'], isSubcommand: true });
    });

    it('fits the subcommands again when the channel changed after the preset filled the form', async () => {
      mockSession();
      const api = mockCommands([]);
      const dialog = await openPresets();
      await userEvent.click(within(dialog).getByRole('button', { name: /^!vip /i }));
      expect(await templateValue('URL')).toContain('(!userid {user})');
      api.set([{ ...HOLA, aliases: ['userid'] }]);
      await userEvent.click(screen.getByRole('button', { name: 'Create command' }));
      await waitFor(() => expect(api.received).toHaveLength(2));
      expect(api.received[0]!.body).toMatchObject({ aliases: ['userid2'] });
      expect(JSON.stringify(api.received[1]!.body)).toContain('(!userid2 {user})');
    });

    it('says when the channel has the command, or another one with its name', async () => {
      const { command } = twitchPreset('en', 'title');
      const stored: Command = { ...HOLA, aliases: ['title'], definition: command.definition };
      mockSession();
      const api = mockCommands([stored]);
      let dialog = await openPresets();
      await userEvent.click(within(dialog).getByRole('button', { name: /^!title/ }));
      expect(await screen.findByText(/You already have this command: !title/)).toBeTruthy();

      cleanup();
      api.set([{ ...HOLA, aliases: ['title'] }]);
      dialog = await openPresets();
      await userEvent.click(within(dialog).getByRole('button', { name: /^!title/ }));
      expect(await screen.findByText(/Another command already uses !title/)).toBeTruthy();
      await userEvent.type(screen.getByLabelText('Aliases'), 'new');
      expect(screen.queryByText(/Another command already uses/)).toBeNull();
    });
  });

  it('edits a command, shows the server message, and follows a new first alias', async () => {
    mockSession();
    const api = mockCommands();
    const { history } = renderApp('/channels/00000000-0000-4000-8000-000000000001/commands/rango');
    expect(await screen.findByRole('heading', { level: 1, name: '!rango' })).toBeTruthy();
    expect(await templateValue('URL')).toBe('https://api.test/rank');
    expect(await templateValue('Header 1 value')).toBe('Bearer {API_KEY}');
    const roles = within(screen.getByRole('group', { name: 'Who can use it' }));
    expect(['Broadcaster', 'Everyone', 'Subscribers', 'VIPs', 'Moderators', 'The bot']
      .map((name) => (roles.getByRole('checkbox', { name }) as HTMLInputElement).checked)).toEqual([true, false, false, true, true, false]);
    expect((screen.getByLabelText(/Subcommand/) as HTMLInputElement).checked).toBe(true);

    await writeTemplate('Response', '{broken');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await findToast('Could not save command: Unclosed {.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();

    await writeTemplate('Response', 'Nivel: {result.tier}');
    await userEvent.clear(screen.getByLabelText('Aliases'));
    await userEvent.type(screen.getByLabelText('Aliases'), '!nivel !rango');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(history.location.pathname).toBe('/channels/00000000-0000-4000-8000-000000000001/commands/nivel'));
    expect(api.received.at(-1)).toMatchObject({ method: 'PUT', path: '/commands/rango', body: { aliases: ['!nivel', '!rango'] } });
    expect(await screen.findByRole('heading', { level: 1, name: '!nivel, !rango' })).toBeTruthy();
    expect(await findToast('Command !nivel saved')).toBeTruthy();
    expect(within(screen.getByRole('form', { name: 'Command' })).queryByText('Saved.')).toBeNull();
  });

  it('says in a toast that the server does not answer', async () => {
    mockSession();
    mockCommands();
    network.use(http.put('/api/channels/00000000-0000-4000-8000-000000000001/commands/rango', () => HttpResponse.error()));
    renderApp('/channels/00000000-0000-4000-8000-000000000001/commands/rango');
    await writeTemplate('Response', 'Otra');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await findToast('Could not save command: Could not reach the server. Check that the bot is running.')).toBeTruthy();
  });

  it('restores an unsaved command draft after opening and returning from the docs on desktop', async () => {
    // Changing between the panel and the guide must not draw a page without what it needs.
    const errors = vi.spyOn(console, 'error');
    mockSession();
    mockCommands();
    (window as unknown as Record<string, unknown>)[DESKTOP_BRIDGE_KEY] = {
      onUpdate: () => () => undefined,
      getUpdate: async () => ({ status: 'none' }),
      setUnsavedChanges: async () => undefined,
      onCloseRequested: () => () => undefined,
      setListening: async () => undefined,
      takeListening: async () => null,
    };
    const { history } = renderApp('/channels/00000000-0000-4000-8000-000000000001/commands/rango');
    window.history.replaceState({ __TSR_index: 0 }, '');
    await writeTemplate('Response', 'Draft still unsaved');

    await userEvent.click(screen.getByRole('link', { name: 'Guide' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'How to create Twitch commands' })).toBeTruthy();
    await act(async () => { await history.back(); });

    expect(await screen.findByLabelText('Response')).toBeTruthy();
    expect(await templateValue('Response')).toBe('Draft still unsaved');

    await userEvent.click(screen.getAllByRole('link', { name: 'Documentation' })[0]!);
    expect(await screen.findByRole('heading', { level: 1, name: 'Getting started with your Twitch bot' })).toBeTruthy();
    await userEvent.click(screen.getAllByRole('link', { name: 'Lists' })[0]!);
    expect(await screen.findByRole('heading', { level: 1, name: 'How to make queues, counters, and rankings on Twitch' })).toBeTruthy();
    await userEvent.click(screen.getAllByRole('link', { name: 'Events' })[0]!);
    expect(await screen.findByRole('heading', { level: 1, name: 'How to thank follows, subs, bits, and raids on Twitch' })).toBeTruthy();

    // The memory router drives the rendered app; model Electron's browser history index and go().
    // DocsLink captured the panel entry at index 0; the guide now has three entries after it.
    window.history.replaceState({ __TSR_index: 3 }, '');
    const go = vi.spyOn(window.history, 'go').mockImplementation((delta = 0) => {
      void (async () => { for (let step = 0; step < Math.abs(delta); step++) await history.back(); })();
    });
    await userEvent.click(screen.getByRole('button', { name: 'Back to the panel' }));
    await waitFor(() => expect(history.location.pathname).toBe('/channels/00000000-0000-4000-8000-000000000001/commands/rango'));
    expect(go).toHaveBeenCalledWith(-3);
    expect(await screen.findByLabelText('Response')).toBeTruthy();
    expect(await templateValue('Response')).toBe('Draft still unsaved');
    expect(errors).not.toHaveBeenCalled();
  });

  it('deletes every alias of a command after confirming', async () => {
    mockSession();
    const api = mockCommands();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/commands');
    await userEvent.click(await screen.findByRole('button', { name: 'Delete !hola' }));
    expect(screen.getByRole('group', { name: 'Delete !hola, !hi?' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(api.received).toEqual([]);

    await userEvent.click(screen.getByRole('button', { name: 'Delete !hola' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(rows()).toEqual(['!rango Subcommand']));
    expect(api.received).toEqual([{ method: 'DELETE', path: '/commands/hola' }, { method: 'DELETE', path: '/commands/hi' }]);
  });

  it('reloads when another tab or the chat changes the commands', async () => {
    mockSession();
    const api = mockCommands();
    const events = mockPanelEvents();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/commands');
    await waitFor(() => expect(rows()).toHaveLength(2));
    await waitFor(() => expect(events.clients).toHaveLength(1));
    api.set([HOLA]);
    events.send({ type: 'channel.changed', channelId: '00000000-0000-4000-8000-000000000001', resource: 'commands' });
    await waitFor(() => expect(rows()).toEqual(['!hola, !hi']));
  });
});

describe('a simple command editor', () => {
  const NEW = '/channels/00000000-0000-4000-8000-000000000001/commands/new';
  const edit = (alias: string) => renderApp(`/channels/00000000-0000-4000-8000-000000000001/commands/${alias}`);
  const advanced = () => screen.findByRole('button', { name: /^Advanced/ });
  const typed = () => screen.queryByRole('group', { name: 'How it is typed in the chat' });
  const command = (definition: Command['definition']): Command => ({ ...HOLA, aliases: ['abrazo'], definition });

  it('keeps the request and the subcommand closed until asked for, and the wait always in view', async () => {
    mockSession();
    mockCommands();
    renderApp(NEW);
    expect((await advanced()).getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByLabelText('Wait (seconds)')).toBeTruthy();
    expect(screen.queryByLabelText('Call an API before answering')).toBeNull();
    expect(screen.queryByLabelText(/^Subcommand/)).toBeNull();
    expect(typed()).toBeNull();

    await userEvent.click(await advanced());
    expect(screen.getByLabelText('Call an API before answering')).toBeTruthy();
    expect(screen.getByLabelText(/^Subcommand/)).toBeTruthy();
    await userEvent.click(await advanced());
    expect(screen.queryByLabelText('Call an API before answering')).toBeNull();
  });

  it.each([
    ['a request', { ...RANGO, isSubcommand: false, counter: 0 }],
    ['a subcommand', { ...HOLA, aliases: ['rango'], isSubcommand: true, counter: 0 }],
  ])('opens at once for %s', async (_case, stored) => {
    mockSession();
    mockCommands([stored]);
    edit('rango');
    expect((await advanced()).getAttribute('aria-expanded')).toBe('true');
  });

  it.each([
    ['the server rejects', 'Response', '{broken'],
    ['has a body that is not JSON', 'Body (JSON)', '{ nope'],
  ])('opens again when saving fails with a request closed: %s', async (_case, field, text) => {
    mockSession();
    mockCommands();
    edit('rango');
    await writeTemplate(field, text);
    await userEvent.click(await advanced());
    expect((await advanced()).getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect((await advanced()).getAttribute('aria-expanded')).toBe('true'));
  });

  it('opens when a preset with a request fills it in', async () => {
    mockSession();
    mockCommands();
    renderApp(NEW);
    expect((await advanced()).getAttribute('aria-expanded')).toBe('false');
    await userEvent.click(screen.getByRole('button', { name: /Use a Twitch preset/ }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Twitch presets' })).getByRole('button', { name: /^!title/ }));
    expect((await advanced()).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByLabelText('Call an API before answering')).toBeTruthy();
  });

  it('shows how the command is typed from the arguments of its response', async () => {
    mockSession();
    const api = mockCommands([command({ response: 'Hola' })]);
    edit('abrazo');
    expect(await screen.findByText(/^Want viewers to type something/)).toBeTruthy();
    await writeTemplate('Response', '{USER.displayName} abraza a {amigo}');
    expect(screen.queryByText(/^Want viewers to type something/)).toBeNull();
    expect(typed()!.textContent).toBe('Typed like this:!abrazo amigo');
    expect(screen.queryByRole('combobox', { name: 'Separator' })).toBeNull();

    await writeTemplate('Response', '{USER.displayName} abraza a {amigo}: {mensaje}');
    expect(typed()!.textContent).toContain('!abrazo amigo / mensaje');
    await chooseOption('Separator', 'Comma ,');
    expect(typed()!.textContent).toContain('!abrazo amigo, mensaje');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.received).toHaveLength(1));
    expect(api.received[0]!.body).toMatchObject({ definition: { response: '{USER.displayName} abraza a {amigo}: {mensaje}', argumentSeparator: ',' } });
  });

  it('says that with a space each argument is a single word', async () => {
    mockSession();
    mockCommands([command({ response: '{amigo}: {mensaje}' })]);
    edit('abrazo');
    await screen.findByRole('combobox', { name: 'Separator' });
    expect(screen.queryByText(/Each value is a single word/)).toBeNull();
    await chooseOption('Separator', 'Space');
    expect(typed()!.textContent).toContain('!abrazo amigo mensaje');
    expect(screen.getByText(/Each value is a single word/)).toBeTruthy();
  });

  it('keeps the separator a command already had, and takes any other', async () => {
    mockSession();
    const api = mockCommands([command({ response: '{amigo}: {mensaje}', argumentSeparator: '#' })]);
    edit('abrazo');
    const other = await screen.findByLabelText('Other separator') as HTMLInputElement;
    expect([other.value, other.required]).toEqual(['#', true]);
    expect(typed()!.textContent).toContain('!abrazo amigo # mensaje');
    await userEvent.clear(other);
    await userEvent.type(other, '>');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.received).toHaveLength(1));
    expect(api.received[0]!.body).toMatchObject({ definition: { argumentSeparator: '>' } });
  });

  it('offers as optional what the request can do without, never what its URL needs', async () => {
    mockSession();
    const request = { method: 'POST', url: 'https://api.test/{ciudad}', headers: {}, body: { note: '{nota}' }, error: 'No' };
    const api = mockCommands([command({ response: 'Listo', request })]);
    edit('abrazo');
    await userEvent.click(await screen.findByRole('checkbox', { name: 'nota is optional' }));
    expect(screen.queryByRole('checkbox', { name: 'ciudad is optional' })).toBeNull();
    expect(typed()!.textContent).toContain('!abrazo ciudad [/ nota]');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.received).toHaveLength(1));
    expect(api.received[0]!.body).toMatchObject({ definition: { optionalArguments: ['nota'] } });
  });

  it('shows the default values only where they are of use, or already there', async () => {
    mockSession();
    mockCommands([command({ response: 'Hola' })]);
    edit('abrazo');
    await screen.findByLabelText('Response');
    expect(screen.queryByRole('region', { name: 'Default values' })).toBeNull();

    cleanup();
    network.use(http.get('/api/channels/00000000-0000-4000-8000-000000000001/commands/abrazo/defaults', () => HttpResponse.json([
      { targetField: '$result', lookupValue: 'pepe', values: { $result: 'Oro' } },
    ])));
    edit('abrazo');
    expect(await screen.findByRole('region', { name: 'Default values' })).toBeTruthy();
  });
});

describe('command defaults', () => {
  it('lists, adds, and deletes the default values of a command', async () => {
    mockSession();
    mockCommands();
    let defaults = [{ targetField: '$result', lookupValue: 'pepe', values: { $result: 'Oro' } }];
    const received: unknown[] = [];
    network.use(
      http.get('/api/channels/00000000-0000-4000-8000-000000000001/commands/rango/defaults', () => HttpResponse.json(defaults)),
      http.put('/api/channels/00000000-0000-4000-8000-000000000001/commands/rango/defaults', async ({ request }) => {
        const body = await request.json() as typeof defaults[number];
        received.push(body);
        defaults = [...defaults, body];
        return new HttpResponse(null, { status: 204 });
      }),
      http.delete('/api/channels/00000000-0000-4000-8000-000000000001/commands/rango/defaults', ({ request }) => {
        const query = new URL(request.url).searchParams;
        received.push(Object.fromEntries(query));
        defaults = defaults.filter(({ lookupValue }) => lookupValue !== query.get('lookupValue'));
        return HttpResponse.json({ removed: 1 });
      }),
    );
    renderApp('/channels/00000000-0000-4000-8000-000000000001/commands/rango');
    const section = await screen.findByRole('region', { name: 'Default values' });
    expect(await within(section).findByText('{"$result":"Oro"}')).toBeTruthy();

    const form = within(section).getByRole('form', { name: 'Add default values' });
    await userEvent.type(within(form).getByLabelText('When the argument is'), 'juan');
    await userEvent.type(within(form).getByLabelText('Values (JSON)'), '[[1]');
    await userEvent.click(within(form).getByRole('button', { name: 'Save default values' }));
    expect(await findToast('The values must be a JSON object.')).toBeTruthy();
    await userEvent.clear(within(form).getByLabelText('Values (JSON)'));
    await userEvent.type(within(form).getByLabelText('Values (JSON)'), '{{"$result": "Plata"}');
    await userEvent.click(within(form).getByRole('button', { name: 'Save default values' }));
    expect(await within(section).findByText('{"$result":"Plata"}')).toBeTruthy();
    expect(await findToast('Default value saved')).toBeTruthy();

    await userEvent.click(within(section).getByRole('button', { name: 'Delete the $result values of pepe' }));
    await userEvent.click(within(section).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(within(section).queryByText('{"$result":"Oro"}')).toBeNull());
    expect(received).toEqual([
      { targetField: '$result', lookupValue: 'juan', values: { $result: 'Plata' } },
      { targetField: '$result', lookupValue: 'pepe' },
    ]);
    expect(await findToast('Default value deleted')).toBeTruthy();
  });
});
