import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChannelSettings, Settings } from '@runge-bot/contracts/channels';
import { mockPanelEvents, mockSession, network, renderApp } from './helpers';

type Received = Array<{ method: string; path: string; body?: unknown }>;

const DEFAULTS: ChannelSettings = {
  allowModAdminCommands: false,
  aiUrl: '',
  aiModel: '',
  aiMemoryMessages: 10,
  aiTrigger: '',
  allowModPanel: false,
  commandPrefix: '!',
};

/** The settings API of channel 1, over in-memory settings that check aiMemoryMessages like the core. */
const mockSettings = (initial: Partial<ChannelSettings> = {}) => {
  let stored: Partial<ChannelSettings> = { ...initial };
  const received: Received = [];
  const answer = (): Settings => ({ settings: { ...DEFAULTS, ...stored }, stored });
  network.use(
    http.get('/api/channels/00000000-0000-4000-8000-000000000001/settings', () => HttpResponse.json(answer())),
    http.put('/api/channels/00000000-0000-4000-8000-000000000001/settings/:key', async ({ params, request }) => {
      const body = await request.json() as { value: unknown };
      received.push({ method: 'PUT', path: `/settings/${String(params.key)}`, body });
      if (params.key === 'aiMemoryMessages' && typeof body.value !== 'number') {
        return HttpResponse.json({ statusCode: 400, message: 'aiMemoryMessages must be a whole number from 1 to 50.' }, { status: 400 });
      }
      stored = { ...stored, [String(params.key)]: body.value };
      return HttpResponse.json(answer());
    }),
    http.delete('/api/channels/00000000-0000-4000-8000-000000000001/settings/:key', ({ params }) => {
      received.push({ method: 'DELETE', path: `/settings/${String(params.key)}` });
      stored = Object.fromEntries(Object.entries(stored).filter(([key]) => key !== params.key));
      return HttpResponse.json(answer());
    }),
  );
  return {
    received,
    /** A change made somewhere else (the chat, another tab). */
    change: (changes: Partial<ChannelSettings>) => { stored = { ...stored, ...changes }; },
  };
};

const OVERLAY_URL = 'http://localhost:3000/overlay/first-token';
const NEW_OVERLAY_URL = 'http://localhost:3000/overlay/second-token';

const mockOverlay = () => {
  let url = OVERLAY_URL;
  const received: Received = [];
  network.use(
    http.get('/api/channels/00000000-0000-4000-8000-000000000001/overlay', () => HttpResponse.json({ url })),
    http.get('/api/channels/00000000-0000-4000-8000-000000000001/overlay/settings', () => HttpResponse.json({ width: 1920, height: 1080 })),
    http.get('/api/channels/00000000-0000-4000-8000-000000000001/overlay/catalog', () => HttpResponse.json([])),
    http.get('/api/channels/00000000-0000-4000-8000-000000000001/overlay/assets', () => HttpResponse.json([])),
    http.post('/api/channels/00000000-0000-4000-8000-000000000001/overlay/token', () => {
      received.push({ method: 'POST', path: '/overlay/token' });
      url = NEW_OVERLAY_URL;
      return HttpResponse.json({ url });
    }),
  );
  return received;
};

const mockOverlayEditor = () => {
  const received: Received = [];
  let canvas = { width: 1920, height: 1080 };
  let saved: { source: string; eventKey: string; enabled: boolean; actions: Array<Record<string, unknown>> } | undefined;
  const channelApi = '/api/channels/00000000-0000-4000-8000-000000000001/overlay';
  network.use(
    http.get(`${channelApi}`, () => HttpResponse.json({ url: OVERLAY_URL })),
    http.post(`${channelApi}/token`, () => HttpResponse.json({ url: NEW_OVERLAY_URL })),
    http.get(`${channelApi}/settings`, () => HttpResponse.json(canvas)),
    http.put(`${channelApi}/settings`, async ({ request }) => {
      const body = await request.json() as typeof canvas;
      canvas = body;
      received.push({ method: 'PUT', path: '/overlay/settings', body });
      return HttpResponse.json(body);
    }),
    http.get(`${channelApi}/catalog`, () => {
      const configured = saved;
      return HttpResponse.json([{
        source: 'eventsub', eventKey: 'onfollow', label: 'onfollow', configured: !!configured,
        ...(configured ? { enabled: configured.enabled, actions: configured.actions.map((action, id) => ({ ...action, id: id + 1, assets: [] })) } : {}),
      }]);
    }),
    http.get(`${channelApi}/assets`, () => HttpResponse.json([])),
    http.put(`${channelApi}/events`, async ({ request }) => {
      const body = await request.json() as Exclude<typeof saved, undefined>;
      saved = body;
      received.push({ method: 'PUT', path: '/overlay/events', body });
      return HttpResponse.json({ id: 1, ...body, actions: body.actions.map((action, id) => ({ ...action, id: id + 1, assets: [] })) });
    }),
    http.post(`${channelApi}/events/remove`, () => new HttpResponse(null, { status: 204 })),
    http.delete(`${channelApi}/assets/:id`, () => new HttpResponse(null, { status: 204 })),
  );
  return received;
};

const EXPORTED = { settings: { aiTrigger: '@ia' }, commands: [{ aliases: ['!hola'], definition: { response: 'Hola' } }], events: [], timers: [], lists: [] };
const SUMMARY = {
  settings: { added: 1, skipped: 0 },
  commands: { added: 1, skipped: 2 },
  events: { added: 0, skipped: 0 },
  timers: { added: 0, skipped: 0 },
  lists: { added: 0, skipped: 0 },
};

const mockImport = (answer: () => Response = () => HttpResponse.json(SUMMARY)) => {
  const received: Received = [];
  network.use(http.post('/api/channels/00000000-0000-4000-8000-000000000001/import', async ({ request }) => {
    received.push({ method: 'POST', path: '/import', body: await request.json() });
    return answer();
  }));
  return received;
};

const jsonFile = (content: string, name = 'streamer.json') => new File([content], name, { type: 'application/json' });

afterEach(() => {
  vi.restoreAllMocks();
});

describe('settings', () => {
  it('turns the moderator options on and off at once', async () => {
    mockSession();
    const { received } = mockSettings();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/settings');
    const panel = await screen.findByRole('switch', { name: 'Moderators can use this panel' });
    expect(panel.getAttribute('aria-checked')).toBe('false');

    await userEvent.click(panel);
    await waitFor(() => expect(panel.getAttribute('aria-checked')).toBe('true'));
    await userEvent.click(screen.getByRole('switch', { name: 'Moderators can use the admin chat commands' }));
    await waitFor(() => expect(received).toHaveLength(2));
    expect(received).toEqual([
      { method: 'PUT', path: '/settings/allowModPanel', body: { value: true } },
      { method: 'PUT', path: '/settings/allowModAdminCommands', body: { value: true } },
    ]);
  });

  it('saves a value, shows the server\'s error, and resets it to its default', async () => {
    mockSession();
    const { received } = mockSettings({ aiUrl: 'http://localhost:1234' });
    renderApp('/channels/00000000-0000-4000-8000-000000000001/settings');
    const url = await screen.findByLabelText('Server URL');
    expect((url as HTMLInputElement).value).toBe('http://localhost:1234');
    expect(screen.getByLabelText('Trigger').getAttribute('placeholder')).toBe('@botty');

    const memory = within(screen.getByRole('form', { name: 'Messages it remembers setting' }));
    await userEvent.clear(memory.getByLabelText('Messages it remembers'));
    await userEvent.type(memory.getByLabelText('Messages it remembers'), 'many');
    await userEvent.click(memory.getByRole('button', { name: 'Save' }));
    expect((await memory.findByRole('alert')).textContent).toBe('aiMemoryMessages must be a whole number from 1 to 50.');
    expect((memory.getByLabelText('Messages it remembers') as HTMLInputElement).value).toBe('many');

    await userEvent.clear(memory.getByLabelText('Messages it remembers'));
    await userEvent.type(memory.getByLabelText('Messages it remembers'), '25');
    await userEvent.click(memory.getByRole('button', { name: 'Save' }));
    expect((await memory.findByRole('status')).textContent).toBe('Messages it remembers saved.');
    expect(memory.queryByRole('alert')).toBeNull();

    const server = within(screen.getByRole('form', { name: 'Server URL setting' }));
    await userEvent.click(server.getByRole('button', { name: 'Reset to default' }));
    expect((await server.findByRole('status')).textContent).toBe('Server URL is back to its default.');
    expect((server.getByLabelText('Server URL') as HTMLInputElement).value).toBe('');
    expect(server.queryByRole('button', { name: 'Reset to default' })).toBeNull();

    expect(received).toEqual([
      { method: 'PUT', path: '/settings/aiMemoryMessages', body: { value: 'many' } },
      { method: 'PUT', path: '/settings/aiMemoryMessages', body: { value: 25 } },
      { method: 'DELETE', path: '/settings/aiUrl' },
    ]);
  });

  it('changes the command prefix', async () => {
    mockSession();
    const { received } = mockSettings();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/settings');
    const prefix = within(await screen.findByRole('form', { name: 'Command prefix setting' }));
    expect((prefix.getByLabelText('Command prefix') as HTMLInputElement).value).toBe('!');

    await userEvent.clear(prefix.getByLabelText('Command prefix'));
    await userEvent.type(prefix.getByLabelText('Command prefix'), '?');
    await userEvent.click(prefix.getByRole('button', { name: 'Save' }));
    expect((await prefix.findByRole('status')).textContent).toBe('Command prefix saved.');
    expect(received).toEqual([{ method: 'PUT', path: '/settings/commandPrefix', body: { value: '?' } }]);
  });

  it('shows a change made somewhere else', async () => {
    mockSession();
    const settings = mockSettings();
    const events = mockPanelEvents();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/settings');
    const model = await screen.findByLabelText('Model');
    await waitFor(() => expect(events.clients).toHaveLength(1));

    settings.change({ aiModel: 'llama' });
    events.send({ type: 'channel.changed', channelId: '00000000-0000-4000-8000-000000000001', resource: 'settings' });
    await waitFor(() => expect((model as HTMLInputElement).value).toBe('llama'));
  });

  it('is only for the broadcaster', async () => {
    mockSession();
    renderApp('/channels/00000000-0000-4000-8000-000000000007/settings');
    expect(await screen.findByRole('heading', { name: 'Only the broadcaster' })).toBeTruthy();
  });
});

describe('overlay', () => {
  it('shows the URL only when asked and copies it', async () => {
    mockSession();
    mockOverlay();
    const writeText = vi.fn(() => Promise.resolve());
    vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue({ writeText } as unknown as Clipboard);
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');
    const url = await screen.findByLabelText('Overlay URL') as HTMLInputElement;
    expect(url.value).toBe(OVERLAY_URL);
    expect(url.type).toBe('password');

    await userEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(url.type).toBe('text');
    await userEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(url.type).toBe('password');

    await userEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith(OVERLAY_URL);
    expect(await screen.findByText('URL copied.')).toBeTruthy();
  });

  it('says how to copy the URL when the browser does not let it', async () => {
    mockSession();
    mockOverlay();
    vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue({ writeText: () => Promise.reject(new Error('denied')) } as unknown as Clipboard);
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');
    await userEvent.click(await screen.findByRole('button', { name: 'Copy' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Could not copy. Show the URL, select it, and copy it.');
  });

  it('regenerates the URL after confirming', async () => {
    mockSession();
    const received = mockOverlay();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');
    await userEvent.click(await screen.findByRole('button', { name: 'Regenerate the overlay URL' }));
    const question = screen.getByRole('group', { name: /Regenerate the URL\?/ });
    await userEvent.click(within(question).getByRole('button', { name: 'Cancel' }));
    expect(received).toEqual([]);

    await userEvent.click(screen.getByRole('button', { name: 'Regenerate the overlay URL' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect((await screen.findByText('New URL ready: update it in OBS.'))).toBeTruthy();
    await waitFor(() => expect((screen.getByLabelText('Overlay URL') as HTMLInputElement).value).toBe(NEW_OVERLAY_URL));
    expect(received).toEqual([{ method: 'POST', path: '/overlay/token' }]);
  });

  it('saves the canvas and edits each alert action on the draggable, resizable layout', async () => {
    mockSession();
    const received = mockOverlayEditor();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');

    await userEvent.clear(await screen.findByLabelText('Width (px)'));
    await userEvent.type(screen.getByLabelText('Width (px)'), '1280');
    await userEvent.clear(screen.getByLabelText('Height (px)'));
    await userEvent.type(screen.getByLabelText('Height (px)'), '720');
    await userEvent.click(screen.getByRole('button', { name: 'Save resolution' }));
    await waitFor(() => expect(received).toContainEqual({ method: 'PUT', path: '/overlay/settings', body: { width: 1280, height: 720 } }));

    await userEvent.click(await screen.findByRole('button', { name: 'onfollow Not configured' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add action' }));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Action type' }), 'iframe');
    await userEvent.type(screen.getByLabelText('Page URL'), 'https://alerts.example/valorant');
    fireEvent.change(screen.getByLabelText('X'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('Y'), { target: { value: '50' } });
    fireEvent.change(screen.getByLabelText('Width'), { target: { value: '500' } });
    fireEvent.change(screen.getByLabelText('Height'), { target: { value: '300' } });
    expect(screen.getByRole('button', { name: 'Action 1' }).getAttribute('style')).toContain('left: 7.8125%');

    await userEvent.click(screen.getByRole('button', { name: 'Save actions' }));
    await waitFor(() => expect(received).toContainEqual({
      method: 'PUT', path: '/overlay/events', body: {
        source: 'eventsub', eventKey: 'onfollow', enabled: true,
        actions: [{ position: 0, type: 'iframe', durationSeconds: 10, config: {
          url: 'https://alerts.example/valorant', layout: { x: 100, y: 50, width: 500, height: 300 },
        }, assets: [] }],
      },
    }));
    expect(await screen.findByText('Actions saved.')).toBeTruthy();
  });

  it('is only for the broadcaster', async () => {
    mockSession();
    renderApp('/channels/00000000-0000-4000-8000-000000000007/overlay');
    expect(await screen.findByRole('heading', { name: 'Only the broadcaster' })).toBeTruthy();
  });
});

describe('export and import', () => {
  it('downloads the export as a file named after the channel', async () => {
    mockSession();
    network.use(http.get('/api/channels/00000000-0000-4000-8000-000000000001/export', () => HttpResponse.json(EXPORTED)));
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => { blobs.push(blob as Blob); return 'blob:export'; });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicked.push(this); });
    renderApp('/channels/00000000-0000-4000-8000-000000000001/data');

    await userEvent.click(await screen.findByRole('button', { name: 'Download export' }));
    await waitFor(() => expect(clicked).toHaveLength(1));
    expect(clicked[0]!.download).toBe('streamer.json');
    expect(clicked[0]!.href).toBe('blob:export');
    expect(JSON.parse(await blobs[0]!.text())).toEqual(EXPORTED);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:export');
  });

  it('shows why the export failed', async () => {
    mockSession();
    network.use(http.get('/api/channels/00000000-0000-4000-8000-000000000001/export', () => HttpResponse.json({ message: 'Only the broadcaster.' }, { status: 403 })));
    renderApp('/channels/00000000-0000-4000-8000-000000000001/data');
    await userEvent.click(await screen.findByRole('button', { name: 'Download export' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Only the broadcaster.');
  });

  it('imports a file, adding only what is missing, and shows what it did', async () => {
    mockSession();
    const received = mockImport();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/data');
    await userEvent.click(await screen.findByRole('button', { name: 'Import' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Choose an export file first.');

    await userEvent.upload(screen.getByLabelText('Export file'), jsonFile(JSON.stringify(EXPORTED)));
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    const summary = await screen.findByRole('table', { name: 'Import summary' });
    expect(within(summary).getByRole('row', { name: 'Commands 1 2' })).toBeTruthy();
    expect(received).toEqual([{ method: 'POST', path: '/import', body: { data: EXPORTED, replaceCommands: false } }]);
  });

  it('replaces a matching command from a single-command file when requested', async () => {
    mockSession();
    const commandFile = { commands: [{ aliases: ['!hola'], definition: { response: 'Hola de nuevo' } }], events: [], timers: [], lists: [] };
    const received = mockImport(() => HttpResponse.json({
      settings: { added: 0, skipped: 0 },
      commands: { added: 0, skipped: 0, replaced: 1 },
      events: { added: 0, skipped: 0 },
      timers: { added: 0, skipped: 0 },
      lists: { added: 0, skipped: 0 },
    }));
    renderApp('/channels/00000000-0000-4000-8000-000000000001/data');
    const input = await screen.findByLabelText('Export file');
    await userEvent.upload(input, jsonFile(JSON.stringify(commandFile), 'runge-bot-hola.json'));

    const replaceCommands = screen.getByRole('checkbox', { name: 'Replace existing commands' }) as HTMLInputElement;
    await waitFor(() => expect(replaceCommands.disabled).toBe(false));
    expect(screen.getByText('Adds only what the channel does not have yet. Existing commands are kept.')).toBeTruthy();
    await userEvent.click(replaceCommands);
    expect(screen.getByText('Replaces commands with matching aliases. Other commands and channel data are kept.')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));

    expect(await screen.findByRole('table', { name: 'Import summary' })).toBeTruthy();
    expect(screen.getByRole('row', { name: 'Commands 0 1 0' })).toBeTruthy();
    expect(received).toEqual([{
      method: 'POST', path: '/import', body: { data: commandFile, replaceCommands: true },
    }]);
  });

  it('replaces matching commands from a full export without a channel-wide confirmation', async () => {
    mockSession();
    const received = mockImport(() => HttpResponse.json({
      settings: { added: 0, skipped: 1 },
      commands: { added: 0, skipped: 2, replaced: 1 },
      events: { added: 0, skipped: 0 },
      timers: { added: 0, skipped: 0 },
      lists: { added: 0, skipped: 0 },
    }));
    renderApp('/channels/00000000-0000-4000-8000-000000000001/data');
    await userEvent.upload(await screen.findByLabelText('Export file'), jsonFile(JSON.stringify(EXPORTED)));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Replace existing commands' }));

    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect(await screen.findByRole('table', { name: 'Import summary' })).toBeTruthy();
    expect(screen.getByRole('row', { name: 'Commands 0 1 2' })).toBeTruthy();
    expect(received).toEqual([{ method: 'POST', path: '/import', body: { data: EXPORTED, replaceCommands: true } }]);
  });

  it('rejects a file that is not JSON and shows the server\'s error', async () => {
    mockSession();
    const received = mockImport(() => HttpResponse.json({ statusCode: 400, message: 'commands must be a list.' }, { status: 400 }));
    renderApp('/channels/00000000-0000-4000-8000-000000000001/data');
    await userEvent.upload(await screen.findByLabelText('Export file'), jsonFile('{ not json'));
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect((await screen.findByRole('alert')).textContent).toBe('The file is not valid JSON.');
    expect(received).toEqual([]);

    await userEvent.upload(screen.getByLabelText('Export file'), jsonFile('{ "commands": "x" }'));
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect((await screen.findByRole('alert')).textContent).toBe('commands must be a list.');
  });

  it('is only for the broadcaster', async () => {
    mockSession();
    renderApp('/channels/00000000-0000-4000-8000-000000000007/data');
    expect(await screen.findByRole('heading', { name: 'Only the broadcaster' })).toBeTruthy();
  });
});
