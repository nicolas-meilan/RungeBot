import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChannelSettings, Settings } from '@runge-bot/contracts/channels';
import type { Editor } from '@tiptap/core';
import { EditorView } from '@codemirror/view';
import { chooseOption, mockExportDownload, mockPanelEvents, mockSession, network, renderApp, writeTemplate } from './helpers';

type Received = Array<{ method: string; path: string; body?: unknown; credentials?: RequestCredentials }>;

const DEFAULTS: ChannelSettings = {
  allowModAdminCommands: false,
  aiUrl: '',
  aiHelperEnabled: true,
  aiChatEnabled: true,
  aiChatLanguage: 'en',
  aiModel: '',
  aiMemoryMessages: 5,
  aiCooldownSeconds: 5,
  aiTrigger: '',
  allowModPanel: false,
};

/** The settings API of channel 1, over in-memory settings that check aiMemoryMessages like the core. */
const mockSettings = (initial: Partial<ChannelSettings> = {}) => {
  let stored: Partial<ChannelSettings> = { ...initial };
  const received: Received = [];
  let aiApiKey = false;
  const answer = (): Settings => ({ settings: { ...DEFAULTS, ...stored }, stored, aiApiKey });
  network.use(
    http.get('/api/channels/00000000-0000-4000-8000-000000000001/settings', () => HttpResponse.json(answer())),
    http.put('/api/channels/00000000-0000-4000-8000-000000000001/settings/ai-api-key', async ({ request }) => {
      received.push({ method: 'PUT', path: '/settings/ai-api-key', body: await request.json() });
      aiApiKey = true;
      return HttpResponse.json(answer());
    }),
    http.delete('/api/channels/00000000-0000-4000-8000-000000000001/settings/ai-api-key', () => {
      received.push({ method: 'DELETE', path: '/settings/ai-api-key' });
      aiApiKey = false;
      return HttpResponse.json(answer());
    }),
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
  let saved: { trigger: Record<string, unknown>; enabled: boolean; elements: Array<Record<string, unknown>> } | undefined;
  const channelApi = '/api/channels/00000000-0000-4000-8000-000000000001/overlay';
  // Newest first, as the server sends them.
  let assets = [
    { id: 16, originalName: 'pixel.png', mediaType: 'image/png', sizeBytes: 68, url: '/overlay-assets/pixel' },
    { id: 15, originalName: 'alert.webm', mediaType: 'video/webm', sizeBytes: 300, url: '/overlay-assets/video' },
    { id: 14, originalName: 'alert.mp3', mediaType: 'audio/mpeg', sizeBytes: 200, url: '/overlay-assets/audio' },
  ];
  network.use(
    http.get(`${channelApi}`, () => HttpResponse.json({ url: OVERLAY_URL })),
    http.get(`${channelApi}/connections`, () => HttpResponse.json({ alerts: false, music: null })),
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
        key: 'eventsub:onfollow', trigger: { sourceType: 'eventsub', eventKey: 'onfollow' }, label: 'onfollow',
        ...(configured ? { configured: { enabled: configured.enabled, elements: configured.elements.map((element, id) => ({ ...element, id: id + 1, position: id })) } } : {}),
      }]);
    }),
    http.get('/api/channels/00000000-0000-4000-8000-000000000001/commands', () => HttpResponse.json([])),
    http.get(`${channelApi}/assets`, () => HttpResponse.json(assets)),
    http.post(`${channelApi}/preview`, async ({ request }) => {
      received.push({ method: 'POST', path: '/overlay/preview', body: await request.json(), credentials: request.credentials });
      return new HttpResponse(null, { status: 204 });
    }),
    http.post(`${channelApi}/assets`, async ({ request }) => {
      const name = decodeURIComponent(request.headers.get('X-File-Name') ?? '');
      received.push({ method: 'POST', path: '/overlay/assets', body: name });
      if (name === 'broken.png') return HttpResponse.json({ statusCode: 400, message: 'Unsupported overlay file.' }, { status: 400 });
      const asset = { id: 17, originalName: name, mediaType: 'image/png', sizeBytes: 1024 * 1024, url: '/overlay-assets/new' };
      assets = [asset, ...assets];
      return HttpResponse.json(asset);
    }),
    http.put(`${channelApi}/triggers`, async ({ request }) => {
      const body = await request.json() as Exclude<typeof saved, undefined>;
      saved = body;
      received.push({ method: 'PUT', path: '/overlay/triggers', body });
      return HttpResponse.json({ key: 'eventsub:onfollow', ...body, elements: body.elements.map((element, id) => ({ ...element, id: id + 1, position: id })) });
    }),
    http.post(`${channelApi}/triggers/remove`, async ({ request }) => {
      received.push({ method: 'POST', path: '/overlay/triggers/remove', body: await request.json() });
      saved = undefined;
      return new HttpResponse(null, { status: 204 });
    }),
    http.delete(`${channelApi}/assets/:id`, () => new HttpResponse(null, { status: 204 })),
  );
  return received;
};

/** The rich text editor of the open text element (it loads lazily). */
/** Adds an element of that type (its full name) to the selected trigger. */
const addElement = (type: string) => userEvent.click(screen.getByRole('button', { name: `Add element: ${type}` }));

const richTextEditor = async (): Promise<Editor> => {
  const box = await screen.findByRole('textbox', { name: 'Text of the element', hidden: true });
  return (box as HTMLElement & { editor: Editor }).editor;
};

/** Types into the rich text editor one character at a time, through its input rules, as a keyboard would. */
const typeRichText = async (text: string) => {
  const editor = await richTextEditor();
  act(() => {
    editor.commands.focus('end');
    for (const character of text) {
      const { view } = editor;
      const { from, to } = view.state.selection;
      const handled = view.someProp('handleTextInput', (handle) => handle(view, from, to, character, () => view.state.tr.insertText(character, from, to)));
      if (!handled) view.dispatch(view.state.tr.insertText(character, from, to));
    }
  });
};

/** The open code editor (it loads lazily). */
const codeEditor = async (): Promise<EditorView> => {
  const content = await waitFor(() => {
    const node = document.querySelector<HTMLElement>('.cm-content');
    expect(node).not.toBeNull();
    return node!;
  });
  return EditorView.findFromDOM(content)!;
};

const replaceCode = async (code: string) => {
  const view = await codeEditor();
  act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: code } }));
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
    received.push({
      method: 'POST', path: `/import${new URL(request.url).search}`,
      body: { type: request.headers.get('content-type'), text: await request.text() },
    });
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
    // The moderators' card takes the whole row, like the others.
    expect(screen.getByRole('region', { name: 'Moderators' }).className).toContain('xl:col-span-2');

    await userEvent.click(panel);
    await waitFor(() => expect(panel.getAttribute('aria-checked')).toBe('true'));
    await userEvent.click(screen.getByRole('switch', { name: 'Moderators can use the admin chat commands' }));
    await waitFor(() => expect(received).toHaveLength(2));
    expect(received).toEqual([
      { method: 'PUT', path: '/settings/allowModPanel', body: { value: true } },
      { method: 'PUT', path: '/settings/allowModAdminCommands', body: { value: true } },
    ]);
  });

  it('turns the panel helper off, from a switch above the chat one', async () => {
    mockSession();
    const { received } = mockSettings();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/ai');
    const toggle = await screen.findByRole('switch', { name: 'Panel helper' });
    expect(screen.getAllByRole('switch').map((option) => option.getAttribute('aria-checked'))).toEqual(['true', 'true']);
    expect(screen.getAllByRole('switch')[0]).toBe(toggle);
    await userEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'));
    expect(received).toEqual([{ method: 'PUT', path: '/settings/aiHelperEnabled', body: { value: false } }]);
  });

  it('pauses and resumes AI replies in chat', async () => {
    mockSession();
    const { received } = mockSettings();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/ai');
    const toggle = await screen.findByRole('switch', { name: 'Reply in chat' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    await userEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'));
    expect(received).toEqual([{ method: 'PUT', path: '/settings/aiChatEnabled', body: { value: false } }]);
  });

  it('changes the AI language without changing the panel language', async () => {
    mockSession();
    const { received } = mockSettings();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/ai');
    await screen.findByRole('combobox', { name: 'AI chat language' });
    await chooseOption('AI chat language', /Esp/);
    await waitFor(() => expect(received).toContainEqual({ method: 'PUT', path: '/settings/aiChatLanguage', body: { value: 'es' } }));
    expect(screen.getByRole('heading', { level: 1, name: 'AI' })).toBeTruthy();
  });

  it('saves a value, shows the server\'s error, and resets it to its default', async () => {
    mockSession();
    const { received } = mockSettings({ aiUrl: 'http://localhost:1234' });
    renderApp('/channels/00000000-0000-4000-8000-000000000001/ai');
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

  it('saves the AI API key without showing it, and removes it', async () => {
    mockSession();
    const { received } = mockSettings();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/ai');
    const form = within(await screen.findByRole('form', { name: 'API key setting' }));
    const input = form.getByLabelText('API key') as HTMLInputElement;
    expect(input.type).toBe('password');
    expect(input.placeholder).toBe('No API key');
    expect(form.queryByRole('button', { name: 'Remove' })).toBeNull();

    await userEvent.type(input, ' sk-secret ');
    await userEvent.click(form.getByRole('button', { name: 'Save' }));
    expect((await form.findByRole('status')).textContent).toBe('API key saved.');
    expect(input.value).toBe('');
    await waitFor(() => expect(input.placeholder).toBe('•••••••• Saved: type another to replace it'));

    await userEvent.click(form.getByRole('button', { name: 'Remove' }));
    expect((await form.findByRole('status')).textContent).toBe('API key removed.');
    await waitFor(() => expect(input.placeholder).toBe('No API key'));
    expect(received).toEqual([
      { method: 'PUT', path: '/settings/ai-api-key', body: { value: 'sk-secret' } },
      { method: 'DELETE', path: '/settings/ai-api-key' },
    ]);
  });

  describe('AI setup guide', () => {
    const CHANNEL = '00000000-0000-4000-8000-000000000001';
    const openAi = () => renderApp(`/channels/${CHANNEL}/ai`);

    it('explains every option the first time, with Groq as the example, and goes on after saving', async () => {
      mockSession();
      const { received } = mockSettings();
      openAi();
      const guide = within(await screen.findByRole('dialog', { name: 'Connect an AI provider' }));
      expect(guide.getByText('https://api.groq.com/openai/v1')).toBeTruthy();
      expect(guide.getByRole('button', { name: 'Copy' })).toBeTruthy();

      const server = within(screen.getByRole('form', { name: 'Server URL setting' }));
      await userEvent.type(server.getByLabelText('Server URL'), 'https://api.groq.com/openai/v1');
      await userEvent.click(server.getByRole('button', { name: 'Save' }));
      await server.findByRole('status');
      expect(received).toContainEqual({ method: 'PUT', path: '/settings/aiUrl', body: { value: 'https://api.groq.com/openai/v1' } });

      const seen = [guide.getByRole('heading').textContent];
      for (let step = 2; step <= 9; step += 1) {
        await userEvent.click(guide.getByRole('button', { name: 'Next' }));
        expect(guide.getByText(`FIRST TIME · ${step} OF 9`)).toBeTruthy();
        seen.push(guide.getByRole('heading').textContent);
        const link = guide.queryByRole('link');
        expect(link?.getAttribute('href')).toBe(step === 2 ? 'https://console.groq.com/keys' : undefined);
        if (step === 3) expect(guide.getByText('openai/gpt-oss-120b')).toBeTruthy();
      }
      expect(new Set(seen).size).toBe(9);
      await userEvent.click(guide.getByRole('button', { name: 'Finish guide' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(localStorage.getItem(`runge_bot_manual_ai_created:${CHANNEL}`)).toBe('1');
    });

    it('brings up the option of each step', async () => {
      const scrolled: Array<string | undefined> = [];
      vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(function (this: Element) {
        scrolled.push((this as HTMLElement).dataset.firstCreate);
      });
      mockSession();
      mockSettings();
      openAi();
      const options = ['aiUrl', 'aiApiKey', 'aiModel', 'aiHelperEnabled', 'aiChatEnabled', 'aiMemoryMessages', 'aiCooldownSeconds', 'aiChatLanguage', 'aiTrigger'];
      for (const [index, option] of options.entries()) {
        if (index > 0) await userEvent.click(screen.getByRole('button', { name: 'Next' }));
        await waitFor(() => expect(scrolled.at(-1)).toBe(`ai-${option}`));
      }
    });

    it('does not come back once skipped', async () => {
      mockSession();
      mockSettings();
      const first = openAi();
      await userEvent.click(await screen.findByRole('button', { name: 'Skip guide' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      first.unmount();
      openAi();
      await screen.findByLabelText('Server URL');
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('does not show when the AI is already set up', async () => {
      mockSession();
      mockSettings({ aiUrl: 'http://localhost:1234/v1' });
      openAi();
      await screen.findByLabelText('Server URL');
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });

  it('says, live, whether the overlay is open somewhere', async () => {
    mockSession();
    mockOverlayEditor();
    let alerts = false;
    network.use(http.get('/api/channels/00000000-0000-4000-8000-000000000001/overlay/connections', () => HttpResponse.json({ alerts, music: null })));
    const events = mockPanelEvents();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');
    expect(await screen.findByText('Overlay not connected')).toBeTruthy();
    await waitFor(() => expect(events.clients).toHaveLength(1));
    alerts = true;
    events.send({ type: 'channel.changed', channelId: '00000000-0000-4000-8000-000000000001', resource: 'overlay-connections' });
    expect(await screen.findByText('Overlay connected')).toBeTruthy();
  });

  it('shows a change made somewhere else', async () => {
    mockSession();
    const settings = mockSettings();
    const events = mockPanelEvents();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/ai');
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
  it('groups aliases into one trigger, orders the catalog, and puts opt-in subcommands last', async () => {
    mockSession();
    mockOverlay();
    network.use(http.get('/api/channels/00000000-0000-4000-8000-000000000001/overlay/catalog', () => HttpResponse.json([
      { key: 'command:1', trigger: { sourceType: 'command', commandId: 1 }, label: '!sub, !sub-alias', aliases: ['!sub', '!sub-alias'], isSubcommand: true },
      { key: 'eventsub:onfollow', trigger: { sourceType: 'eventsub', eventKey: 'onfollow' }, label: 'onfollow' },
      { key: 'eventsub:onpowerupclaim', trigger: { sourceType: 'eventsub', eventKey: 'onpowerupclaim' }, label: 'Channel point redemption' },
      { key: 'command:2', trigger: { sourceType: 'command', commandId: 2 }, label: '!hello, !helloalias', aliases: ['!hello', '!helloalias'], configured: { enabled: true, elements: [] } },
      { key: 'builtin:help', trigger: { sourceType: 'builtin', command: 'help' }, label: '!help', aliases: ['!help'] },
      { key: 'powerup:reward-1', trigger: { sourceType: 'powerup', eventKey: 'reward-1' }, label: 'First reward', configured: { enabled: true, elements: [] } },
    ])));
    const commandRequest = vi.fn(() => HttpResponse.json([]));
    network.use(http.get('/api/channels/00000000-0000-4000-8000-000000000001/commands', commandRequest));
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');

    const list = await screen.findByRole('region', { name: 'Commands and events' });
    expect(await screen.findByTestId('overlay-empty-selection')).toBeTruthy();
    expect(list.querySelector('button[aria-pressed="true"]')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Add element' })).toBeNull();
    await userEvent.click(await within(list).findByRole('button', { name: 'Follow' }));
    expect(screen.queryByTestId('overlay-empty-selection')).toBeNull();
    const overlayPageFrame = screen.getByTestId('page-scroll').firstElementChild;
    expect(overlayPageFrame?.className).toContain('max-w-none');
    expect(overlayPageFrame?.className).toContain('lg:px-5');
    expect(screen.getByRole('main').className).toContain('overflow-hidden');
    // The overlay editor starts with the menu collapsed to its icons.
    expect(screen.getByRole('button', { name: 'Expand the menu' }).getAttribute('aria-expanded')).toBe('false');
    // The list, the canvas, and under it the elements; the layout follows the page's own width, never a forced minimum.
    const columns = ['overlay-trigger-column', 'overlay-canvas-column', 'overlay-elements-column'].map((testId) => screen.getByTestId(testId));
    expect(columns[0]!.compareDocumentPosition(columns[1]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(columns[1]!.compareDocumentPosition(columns[2]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByTestId('overlay-page').className).toContain('@container');
    expect(screen.getByTestId('overlay-page').style.minWidth).toBe('');
    expect(screen.getByTestId('overlay-layout').className).toContain('@3xl:grid-cols-');
    // The workspace never splits: the canvas above, the elements below at its full width.
    expect(screen.getByTestId('overlay-workspace').className).not.toContain('grid-cols-');
    // Narrow: the selected trigger hides the list and offers a way back to it.
    expect(columns[0]!.className).toContain('@max-3xl:hidden');
    expect(screen.getByRole('button', { name: 'Commands and events' }).className).toContain('@3xl:hidden');
    // The files live in the element's file dialog, and the OBS URL in the header's dialog.
    expect(screen.queryByTestId('overlay-assets-library')).toBeNull();
    expect(screen.queryByTestId('overlay-browser-source')).toBeNull();
    expect(screen.getByRole('button', { name: 'Browser source' })).toBeTruthy();
    const triggerList = await screen.findByTestId('overlay-trigger-list');
    expect(triggerList.className).toContain('overflow-y-auto');
    expect(triggerList.className).toContain('-mr-5');
    expect(triggerList.className).toContain('pr-5');
    // The canvas shrinks to fit instead of scrolling.
    expect((await screen.findByTestId('overlay-editing-canvas-viewport')).className).not.toContain('overflow-auto');
    const canvasTabs = screen.getByRole('tablist', { name: 'Canvas view' });
    expect(screen.queryByRole('button', { name: 'Test alert' })).toBeNull();
    const previewFrame = screen.getByTitle('Preview');
    await userEvent.click(screen.getByRole('tab', { name: 'Preview' }));
    expect(screen.getByRole('tablist', { name: 'Canvas view' })).toBe(canvasTabs);
    expect(screen.getByRole('button', { name: 'Test alert' })).toBeTruthy();
    // The tabs sit by the title; the test button is outside their group, so it never moves them.
    expect(canvasTabs.parentElement!.querySelector('h2')).toBeTruthy();
    expect(canvasTabs.parentElement!.contains(screen.getByRole('button', { name: 'Test alert' }))).toBe(false);
    expect(screen.getByTitle('Preview')).toBe(previewFrame);
    expect((await screen.findByTestId('overlay-preview-canvas-viewport')).className).not.toContain('overflow-auto');
    // The preview page lays out at the canvas resolution, as in OBS, and is scaled down whole to fit.
    expect(previewFrame.style.width).toBe('1920px');
    expect(previewFrame.style.height).toBe('1080px');
    expect(previewFrame.style.transform).toMatch(/^scale\(/);
    expect(previewFrame.parentElement!.className).toContain('overflow-hidden');
    await userEvent.click(screen.getByRole('tab', { name: 'Editing canvas' }));
    expect(screen.getByTitle('Preview')).toBe(previewFrame);
    const getVisibleTriggerNames = () => Array.from(list.querySelectorAll('button[aria-pressed]')).map((button) => button.textContent);
    await waitFor(() => expect(getVisibleTriggerNames().join(' ')).toContain('!hello'));
    expect(getVisibleTriggerNames().join(' ')).toContain('Follow');
    expect(getVisibleTriggerNames().join(' ')).toContain('Every redemption');
    expect(getVisibleTriggerNames().join(' ')).not.toContain('Channel point redemption');
    expect(getVisibleTriggerNames().join(' ')).not.toContain('!sub');
    const sourceButtons = () => Array.from(list.querySelectorAll<HTMLButtonElement>('button[data-source]'));
    expect(sourceButtons().map((button) => button.dataset.source)).toEqual(['eventsub', 'eventsub', 'powerup', 'command', 'builtin']);
    expect(sourceButtons().filter((button) => button.dataset.triggerKey === 'command:2')).toHaveLength(1);
    expect(sourceButtons()[3]!.textContent).toContain('!hello, !helloalias');
    expect(sourceButtons()[3]!.querySelector('[title="!hello, !helloalias"]')?.className).toContain('truncate');
    expect(commandRequest).not.toHaveBeenCalled();
    expect(sourceButtons()[0]!.querySelector('.text-sky-400')).toBeTruthy();
    expect(sourceButtons()[1]!.querySelector('.text-sky-400')).toBeTruthy();
    expect(sourceButtons()[2]!.querySelector('.text-warn')).toBeTruthy();
    expect(sourceButtons()[3]!.querySelector('.text-accent')).toBeTruthy();
    expect(sourceButtons()[4]!.textContent).toBe('!help');
    expect(sourceButtons()[3]!.querySelector('.bg-accent-soft')).toBeNull();
    expect(sourceButtons()[3]!.querySelector('[title="!hello, !helloalias"]')?.className).toContain('whitespace-nowrap');
    expect(sourceButtons()[3]!.querySelector('.bg-ok-soft svg')).toBeTruthy();
    expect(sourceButtons()[0]!.textContent).not.toContain('Twitch event');
    expect(sourceButtons()[3]!.textContent).not.toContain('Command');
    expect(sourceButtons()[0]!.textContent).not.toContain('Not configured');
    expect(getVisibleTriggerNames().join(' ')).toContain('First reward');
    expect(screen.queryByRole('combobox', { name: 'Configuration' })).toBeNull();

    await userEvent.click(sourceButtons()[0]!);
    expect(sourceButtons()[0]!.className).toContain('bg-sky-400/10');
    expect(sourceButtons()[0]!.className).toContain('border-l-sky-400');
    expect(screen.getByText('Elements configured for Follow.')).toBeTruthy();
    await userEvent.click(sourceButtons()[2]!);
    expect(sourceButtons()[2]!.className).toContain('bg-warn-soft');
    expect(sourceButtons()[2]!.className).toContain('border-l-warn');

    expect(screen.queryByRole('checkbox', { name: 'Show subcommands' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Filter triggers' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Show subcommands' }));
    await waitFor(() => expect(getVisibleTriggerNames().join(' ')).toContain('!sub'));
    expect(getVisibleTriggerNames().join(' ')).toMatch(/Follow.*Every redemption.*First reward.*!hello.*!sub/);
    expect(screen.getByText('Subcommand')).toBeTruthy();
    await userEvent.click(screen.getByRole('combobox', { name: 'Trigger type' }));
    await userEvent.click(screen.getByRole('option', { name: 'Commands' }));
    await waitFor(() => expect(getVisibleTriggerNames().join(' ')).toContain('!hello'));
    expect(getVisibleTriggerNames().join(' ')).not.toContain('Follow');
  });

  it('shows the URL only when asked and copies it', async () => {
    mockSession();
    mockOverlay();
    const writeText = vi.fn(() => Promise.resolve());
    vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue({ writeText } as unknown as Clipboard);
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');
    await userEvent.click(await screen.findByRole('button', { name: 'Browser source' }));
    const source = await screen.findByRole('dialog', { name: 'Browser source' });
    expect(within(source).getByText('For safety, set this source\'s Page permissions to "No access to OBS".')).toBeTruthy();
    const url = await within(source).findByLabelText('Overlay URL') as HTMLInputElement;
    expect(url.value).toBe(OVERLAY_URL);
    expect(url.type).toBe('password');

    await userEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(url.type).toBe('text');
    await userEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(url.type).toBe('password');

    await userEvent.click(screen.getByRole('button', { name: 'Copy' }));
    expect(writeText).toHaveBeenCalledWith(OVERLAY_URL);
    const notifications = await screen.findByRole('region', { name: 'Notifications', hidden: true });
    expect(await within(notifications).findByText('Overlay URL copied.')).toBeTruthy();
  });

  it('lists the elements beside the settings of the one chosen and keeps the duration label on one line', async () => {
    mockSession();
    mockOverlayEditor();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');

    const list = await screen.findByRole('region', { name: 'Commands and events' });
    await userEvent.click(await within(list).findByRole('button', { name: 'Follow' }));
    await addElement('Image, audio, or video');
    expect(screen.getByRole('button', { name: 'Edit element 1' }).getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelectorAll('section[aria-label="Element settings"]')).toHaveLength(1);
    const durationLabel = screen.getByText('Duration');
    expect(durationLabel.parentElement?.className).toContain('whitespace-nowrap');

    // A new element is chosen, of the type asked for.
    await addElement('Text');
    expect(screen.getByRole('button', { name: 'Edit element 1' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Edit element 2' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Element 2' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Element type' }).textContent).toContain('Text');
    expect(document.querySelectorAll('section[aria-label="Element settings"]')).toHaveLength(1);

    await userEvent.click(screen.getByRole('button', { name: 'Edit element 1' }));
    expect(screen.getByRole('button', { name: 'Edit element 1' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Edit element 2' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('heading', { name: 'Element 1' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Element type' }).textContent).toContain('Image, audio, or video');

    // Moving keeps the moved element chosen; removing it leaves none.
    await userEvent.click(screen.getByRole('button', { name: 'Move element down' }));
    expect(screen.getByRole('button', { name: 'Edit element 2' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('heading', { name: 'Element 2' })).toBeTruthy();
    expect(screen.getByRole('combobox', { name: 'Element type' }).textContent).toContain('Image, audio, or video');
    await userEvent.click(screen.getByRole('button', { name: 'Remove element' }));
    expect(screen.queryByRole('button', { name: 'Edit element 2' })).toBeNull();
    expect(screen.getByText('Choose an element from the list to edit it, or click its box on the canvas.')).toBeTruthy();
  });

  it('sums up each element and duplicates one', async () => {
    mockSession();
    mockOverlayEditor();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');

    await userEvent.click(await screen.findByRole('button', { name: 'Follow' }));
    await addElement('Website (iframe)');
    expect((screen.getByRole('button', { name: 'Save elements' }) as HTMLButtonElement).disabled).toBe(true);
    await writeTemplate('Page URL', 'https://alerts.example/valorant');
    expect((screen.getByRole('button', { name: 'Save elements' }) as HTMLButtonElement).disabled).toBe(false);
    // The list tells elements apart by what they show.
    expect(screen.getByRole('button', { name: 'Edit element 1' }).textContent).toContain('alerts.example');


    // Pointing at an element in the list outlines its box on the canvas.
    await userEvent.click(screen.getByRole('button', { name: 'Edit element 1' }));
    await userEvent.click(screen.getByRole('button', { name: 'Duplicate element' }));
    expect(screen.getByRole('button', { name: 'Edit element 2' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Edit element 2' }).textContent).toContain('alerts.example');
    const boxes = screen.getAllByLabelText('External page').filter((node) => node.closest('[data-overlay-canvas]'));
    expect(boxes).toHaveLength(2);
    await userEvent.hover(screen.getByRole('button', { name: 'Edit element 1' }));
    expect(boxes[0]!.className).toContain('ring-white/60');
    await userEvent.unhover(screen.getByRole('button', { name: 'Edit element 1' }));
    expect(boxes[0]!.className).not.toContain('ring-white/60');
  });

  it('explains the overlay with an example and the guide links until a trigger is chosen', async () => {
    mockSession();
    mockOverlayEditor();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');

    const empty = await screen.findByTestId('overlay-empty-selection');
    expect(screen.getByText('Choose a command, event, or reward from the list to set up its alert.')).toBeTruthy();
    // What each element can show, beside how it works.
    expect(within(within(empty).getByRole('region', { name: 'What it can show' })).getAllByRole('listitem')).toHaveLength(4);
    expect(within(empty).getByText('Add the overlay to OBS once, from Browser source at the top.')).toBeTruthy();
    expect(within(empty).getByText('🎉 {USER.displayName} joined the channel!')).toBeTruthy();
    expect(within(empty).getByRole('link', { name: /Read the guide/ }).getAttribute('href')).toBe('/docs/overlay#elements');
    expect(within(empty).getByRole('link', { name: /See recipes/ }).getAttribute('href')).toBe('/docs/recipes');

    await userEvent.click(await screen.findByRole('button', { name: 'Follow' }));
    expect(screen.queryByTestId('overlay-empty-selection')).toBeNull();
    expect(screen.queryByRole('complementary', { name: 'Help' })).toBeNull();
  });

  it('shows a toast when the browser does not let it copy the URL', async () => {
    mockSession();
    mockOverlay();
    vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue({ writeText: () => Promise.reject(new Error('denied')) } as unknown as Clipboard);
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');
    await userEvent.click(await screen.findByRole('button', { name: 'Browser source' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Copy' }));
    const notifications = await screen.findByRole('region', { name: 'Notifications', hidden: true });
    expect(await within(notifications).findByText('Could not copy the overlay URL.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows operation errors as toasts instead of inline alerts', async () => {
    mockSession();
    mockOverlayEditor();
    network.use(http.put('/api/channels/00000000-0000-4000-8000-000000000001/overlay/settings', () => HttpResponse.json(
      { message: 'Could not save the overlay resolution.' }, { status: 500 },
    )));
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');

    await screen.findByRole('button', { name: 'Follow' });
    const saveResolution = screen.getByRole('button', { name: 'Save resolution' });
    await waitFor(() => expect((saveResolution as HTMLButtonElement).disabled).toBe(false));
    await userEvent.click(saveResolution);
    const notifications = await screen.findByRole('region', { name: 'Notifications' });
    expect(await within(notifications).findByText('Overlay action failed: Could not save the overlay resolution.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows overlay data loading errors as toasts instead of inline alerts', async () => {
    mockSession();
    mockOverlayEditor();
    network.use(http.get('/api/channels/00000000-0000-4000-8000-000000000001/overlay/catalog', () => HttpResponse.json(
      { message: 'Could not load overlay triggers.' }, { status: 503 },
    )));
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');

    const notifications = await screen.findByRole('region', { name: 'Notifications' });
    expect(await within(notifications).findByText('Overlay action failed: Could not load overlay triggers.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('regenerates the URL after confirming', async () => {
    mockSession();
    const received = mockOverlay();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');
    await userEvent.click(await screen.findByRole('button', { name: 'Browser source' }));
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

  it('saves a trigger with independent, movable elements on the canvas', async () => {
    mockSession();
    const received = mockOverlayEditor();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');

    const canvasSize = await screen.findByLabelText('Canvas resolution (width x height)') as HTMLInputElement;
    await waitFor(() => expect(canvasSize.disabled).toBe(false));
    fireEvent.change(canvasSize, { target: { value: '1280x720' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save resolution' }));
    await waitFor(() => expect(received).toContainEqual({ method: 'PUT', path: '/overlay/settings', body: { width: 1280, height: 720 } }));

    const followTrigger = await screen.findByRole('button', { name: 'Follow' });
    await userEvent.click(followTrigger);
    await addElement('Website (iframe)');
    await writeTemplate('Page URL', 'https://alerts.example/valorant');
    fireEvent.change(screen.getByLabelText('External page X'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('Delay'), { target: { value: '2' } });
    fireEvent.change(within(screen.getByTestId('overlay-elements-editor')).getByLabelText('Cooldown (secs)'), { target: { value: '30' } });

    await addElement('Image, audio, or video');
    expect((screen.getByRole('button', { name: 'Save elements' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Choose a file' }));
    const library = await screen.findByRole('dialog', { name: 'File library' });
    await userEvent.click(within(library).getByRole('button', { name: 'pixel.png' }));
    await userEvent.click(within(library).getByRole('button', { name: 'Use file' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'File library' })).toBeNull());
    expect(screen.getByAltText('pixel.png')).toBeTruthy();
    expect(screen.getAllByLabelText('External page')).toHaveLength(1);

    await userEvent.click(screen.getByRole('button', { name: 'Save elements' }));
    await waitFor(() => expect(received).toContainEqual({
      method: 'PUT', path: '/overlay/triggers', body: {
        trigger: { sourceType: 'eventsub', eventKey: 'onfollow' }, enabled: true, cooldownSeconds: 30, queued: false,
        elements: [
          { type: 'iframe', durationSeconds: 10, delaySeconds: 2, config: { url: 'https://alerts.example/valorant', layout: { x: 100, y: 270, width: 320, height: 180 } } },
          { type: 'media', durationSeconds: 10, delaySeconds: 0, config: { layout: { x: 480, y: 270, width: 320, height: 180 } }, assetId: 16 },
        ],
      },
    }));
  });

  it('keeps a typed size while writing it and fits the box in the canvas', async () => {
    mockSession();
    const received = mockOverlayEditor();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');

    await userEvent.click(await screen.findByRole('button', { name: 'Follow' }));
    await addElement('Website (iframe)');
    await writeTemplate('Page URL', 'https://alerts.example/valorant');

    // Each key is applied, but the field keeps 9 and 90 instead of jumping to a minimum.
    const boxWidth = screen.getByLabelText('External page Width') as HTMLInputElement;
    await userEvent.clear(boxWidth);
    await userEvent.type(boxWidth, '900');
    expect(boxWidth.value).toBe('900');
    await userEvent.tab();
    expect(boxWidth.value).toBe('900');

    // X past the canvas stops where the box still fits (1920 - 900).
    const boxX = screen.getByLabelText('External page X') as HTMLInputElement;
    await userEvent.clear(boxX);
    await userEvent.type(boxX, '1500{Enter}');
    expect(boxX.value).toBe('1020');

    await userEvent.click(within(screen.getByRole('group', { name: 'Vertical alignment of External page' })).getByRole('button', { name: 'Align top' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save elements' }));
    await waitFor(() => expect(received).toContainEqual(expect.objectContaining({
      path: '/overlay/triggers',
      body: expect.objectContaining({ elements: [expect.objectContaining({ config: expect.objectContaining({ layout: { x: 1020, y: 0, width: 900, height: 270 } }) })] }),
    })));
  });

  it('tests the draft in the preview and in the open overlays of its token, and removes a saved trigger', async () => {
    mockSession();
    const received = mockOverlayEditor();
    const posted: unknown[] = [];
    vi.stubGlobal('BroadcastChannel', class {
      constructor(readonly name: string) {}
      postMessage(message: unknown) { posted.push({ channel: this.name, message }); }
      close() {}
    });
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');

    await userEvent.click(await screen.findByRole('button', { name: 'Follow' }));
    await addElement('Text');
    await typeRichText('Hi {USER.displayName}');
    await userEvent.click(screen.getByRole('tab', { name: 'Preview' }));
    await userEvent.click(screen.getByRole('button', { name: 'Test alert' }));
    expect(posted).toEqual([{ channel: 'runge-overlay-preview', message: expect.objectContaining({
      type: 'RUNGE_OVERLAY_PREVIEW',
      token: 'first-token',
      config: expect.objectContaining({ triggers: [expect.objectContaining({ key: 'eventsub:onfollow', elements: [expect.objectContaining({ type: 'text', position: 0 })] })] }),
      event: expect.objectContaining({ value: expect.objectContaining({ overlayTriggers: ['eventsub:onfollow'] }) }),
    }) }]);
    await waitFor(() => expect(received).toContainEqual(expect.objectContaining({
      method: 'POST', path: '/overlay/preview', body: expect.objectContaining({
        type: 'RUNGE_OVERLAY_PREVIEW', config: expect.any(Object), event: expect.any(Object),
      }),
    })));
    const panelPreview = received.find((request) => request.path === '/overlay/preview')!;
    expect(panelPreview.body).not.toHaveProperty('token');
    expect(panelPreview.credentials).toBe('same-origin');
    vi.unstubAllGlobals();

    await userEvent.click(screen.getByRole('button', { name: 'Save elements' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Remove configuration' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(received).toContainEqual({ method: 'POST', path: '/overlay/triggers/remove', body: { trigger: { sourceType: 'eventsub', eventKey: 'onfollow' } } }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove configuration' })).toBeNull());
    expect(screen.getByText('This trigger has no elements yet. Add elements to start building its alert.')).toBeTruthy();
  });
  it('downloads the export archive of a saved alert, named after its command', async () => {
    mockSession();
    mockOverlay();
    network.use(http.get('/api/channels/00000000-0000-4000-8000-000000000001/overlay/catalog', () => HttpResponse.json([
      { key: 'eventsub:onfollow', trigger: { sourceType: 'eventsub', eventKey: 'onfollow' }, label: 'onfollow' },
      { key: 'command:2', trigger: { sourceType: 'command', commandId: 2 }, label: '!hello, !helloalias', aliases: ['!hello', '!helloalias'], configured: { enabled: true, elements: [] } },
    ])));
    const { saved } = mockExportDownload('overlay/command%3A2');
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');
    const list = await screen.findByRole('region', { name: 'Commands and events' });
    // Only a saved alert has something to export.
    await userEvent.click(await within(list).findByRole('button', { name: 'Follow' }));
    expect(screen.queryByRole('button', { name: /^Export the alert/ })).toBeNull();
    await userEvent.click(list.querySelector<HTMLButtonElement>('button[data-trigger-key="command:2"]')!);
    await userEvent.click(await screen.findByRole('button', { name: /^Export the alert of !hello/ }));
    await waitFor(() => expect(saved.map(({ name }) => name)).toEqual(['runge-bot-overlay-hello.zip']));
  });
  it('edits movable text, visibility, TTS volume, and persists the text configuration', async () => {
    mockSession();
    const received = mockOverlayEditor();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');

    await userEvent.click(await screen.findByRole('button', { name: 'Follow' }));
    await addElement('Text');
    await typeRichText('Thanks for following!');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Read aloud (TTS)' }));
    fireEvent.change(screen.getByRole('slider', { name: 'TTS volume: 100%' }), { target: { value: '35' } });
    fireEvent.change(screen.getByLabelText('Voice'), { target: { value: 'Sabina' } });
    expect(screen.getByTestId('overlay-editing-canvas-viewport').textContent).toContain('Thanks for following!');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Visible on the overlay' }));
    expect(screen.getByTestId('overlay-editing-canvas-viewport').textContent).not.toContain('Thanks for following!');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Visible on the overlay' }));
    expect(screen.getByTestId('overlay-editing-canvas-viewport').textContent).toContain('Thanks for following!');
    fireEvent.change(screen.getByLabelText('Text X'), { target: { value: '120' } });
    await userEvent.click(screen.getByRole('button', { name: 'Save elements' }));

    await waitFor(() => expect(received).toContainEqual(expect.objectContaining({
      path: '/overlay/triggers',
      body: expect.objectContaining({ elements: [expect.objectContaining({
        type: 'text',
        config: expect.objectContaining({
          content: [[{ text: 'Thanks for following!' }]], style: expect.objectContaining({ preset: 'classic' }),
          visible: true, tts: true, ttsVolume: 35, ttsVoice: 'Sabina',
          layout: expect.objectContaining({ x: 120 }),
        }),
      })] }),
    })));
  });

  it('inserts variables for the selected event at the text cursor', async () => {
    mockSession();
    mockOverlayEditor();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');

    await userEvent.click(await screen.findByRole('button', { name: 'Follow' }));
    await addElement('Text');
    await typeRichText('Gracias ');
    await userEvent.click(screen.getByRole('button', { name: 'Variables' }));
    const dialog = await screen.findByRole('dialog', { name: 'Variables' });
    // Every variable is written out: the event's own fields, never a bare {DATA.}.
    for (const name of ['DATA.user_name', 'DATA.followed_at', 'EVENT.key', 'SILENT_RESPONSE']) {
      expect(within(dialog).getByRole('button', { name: `Insert ${name}` })).toBeTruthy();
    }
    expect(within(dialog).queryByRole('button', { name: 'Insert USER.isMod' })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Insert DATA.' })).toBeNull();
    // An open variable is offered once, to write its own path.
    expect(within(dialog).getByRole('button', { name: 'Insert DATA.<field>' })).toBeTruthy();
    // Only variables: the overlay runs no functions.
    expect(within(dialog).queryByRole('button', { name: 'Functions' })).toBeNull();
    expect(within(dialog).getByRole('link', { name: /Open the overlay guide/ }).getAttribute('href')).toBe('/docs/overlay');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Insert USER.displayName' }));
    expect((await richTextEditor()).getJSON().content?.[0]?.content).toEqual([
      { type: 'text', text: 'Gracias ' }, { type: 'variable', attrs: { name: 'USER.displayName' } },
    ]);
  });

  it('formats rich text, turns typed variables into chips, and asks for the field of an open variable', async () => {
    mockSession();
    const received = mockOverlayEditor();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');

    await userEvent.click(await screen.findByRole('button', { name: 'Follow' }));
    await addElement('Text');
    // Only the trigger's variables become chips.
    await typeRichText('Hola {USER.displayName} y {NOPE} ');
    expect((await richTextEditor()).getJSON().content?.[0]?.content).toEqual([
      { type: 'text', text: 'Hola ' }, { type: 'variable', attrs: { name: 'USER.displayName' } }, { type: 'text', text: ' y {NOPE} ' },
    ]);

    await userEvent.click(screen.getByRole('button', { name: 'Variables' }));
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Variables' })).getByRole('button', { name: 'Insert DATA.<field>' }));
    await userEvent.keyboard('{Escape}');
    const path = await screen.findByLabelText('Field of DATA');
    expect((screen.getByRole('button', { name: 'Save elements' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.type(path, 'user_name');
    expect(screen.getByRole('group', { name: 'Variable DATA.user_name' })).toBeTruthy();

    const editor = await richTextEditor();
    act(() => { editor.commands.selectAll(); });
    await userEvent.click(screen.getByRole('button', { name: 'Bold' }));
    await userEvent.click(screen.getByRole('radio', { name: /TikTok/ }));
    expect(screen.getByTestId('overlay-editing-canvas-viewport').textContent).toContain('Hola {USER.displayName}');
    await userEvent.click(screen.getByRole('button', { name: 'Save elements' }));

    await waitFor(() => expect(received).toContainEqual(expect.objectContaining({
      path: '/overlay/triggers',
      body: expect.objectContaining({ elements: [expect.objectContaining({
        type: 'text',
        config: expect.objectContaining({
          content: [[
            { text: 'Hola ', bold: true }, { variable: 'USER.displayName', bold: true }, { text: ' y {NOPE} ', bold: true }, { variable: 'DATA.user_name', bold: true },
          ]],
          style: expect.objectContaining({ preset: 'tiktok' }),
        }),
      })] }),
    })));
  });

  it('edits inline HTML, CSS, and JavaScript without uploading code files', async () => {
    mockSession();
    const received = mockOverlayEditor();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');

    await userEvent.click(await screen.findByRole('button', { name: 'Follow' }));
    await addElement('HTML/CSS/JS');
    await userEvent.click(screen.getByRole('button', { name: 'Variables' }));
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Insert USER.displayName' }));
    await userEvent.keyboard('{Escape}');
    expect((await codeEditor()).state.doc.toString()).toContain('{USER.displayName}');
    expect(document.querySelector('textarea')).toBeNull();
    await userEvent.click(screen.getByRole('tab', { name: 'CSS' }));
    await waitFor(() => expect(document.querySelector('.cm-content')?.getAttribute('aria-labelledby')).toContain('code-tab-css'));
    await replaceCode('.alert { color: red; }');
    await userEvent.click(screen.getByRole('tab', { name: 'JS' }));
    await waitFor(() => expect(document.querySelector('.cm-content')?.getAttribute('aria-labelledby')).toContain('code-tab-js'));
    await replaceCode('window.ready = true;');
    await userEvent.click(screen.getByRole('tab', { name: 'CSS' }));
    await waitFor(async () => expect((await codeEditor()).state.doc.toString()).toBe('.alert { color: red; }'));
    await userEvent.click(screen.getByRole('button', { name: 'Save elements' }));

    await waitFor(() => expect(received).toContainEqual(expect.objectContaining({
      path: '/overlay/triggers',
      body: expect.objectContaining({ elements: [expect.objectContaining({
        type: 'html',
        config: expect.objectContaining({ html: expect.stringContaining('{USER.displayName}'), css: '.alert { color: red; }', js: 'window.ready = true;' }),
      })] }),
    })));
  });
  it('picks a file from the library, newest first, and shows an upload first and selected', async () => {
    mockSession();
    const received = mockOverlayEditor();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');

    await userEvent.click(await screen.findByRole('button', { name: 'Follow' }));
    await addElement('Image, audio, or video');
    await userEvent.click(screen.getByRole('button', { name: 'Choose a file' }));
    const library = await screen.findByRole('dialog', { name: 'File library' });
    const files = () => within(within(library).getByRole('list', { name: 'File library' })).getAllByRole('listitem')
      .map((item) => item.querySelector('button[aria-pressed]')?.getAttribute('aria-label'));
    expect(files()).toEqual(['pixel.png', 'alert.webm', 'alert.mp3']);
    expect(within(library).getByText('0.0 MB of 250.0 MB · 3 of 500 files')).toBeTruthy();
    expect((within(library).getByRole('button', { name: 'Use file' }) as HTMLButtonElement).disabled).toBe(true);
    await userEvent.click(within(library).getByRole('button', { name: 'Audio' }));
    expect(files()).toEqual(['alert.mp3']);

    await userEvent.upload(within(library).getByLabelText('Upload files'), new File(['png'], 'new.png', { type: 'image/png' }));
    const notifications = await screen.findByRole('region', { name: 'Notifications', hidden: true });
    expect(await within(notifications).findByText('Overlay file uploaded.')).toBeTruthy();
    await waitFor(() => expect(files()).toEqual(['new.png', 'pixel.png', 'alert.webm', 'alert.mp3']));
    expect(within(library).getByRole('button', { name: 'new.png' }).getAttribute('aria-pressed')).toBe('true');
    expect(within(library).getByText('1.0 MB of 250.0 MB · 4 of 500 files')).toBeTruthy();

    await userEvent.upload(within(library).getByLabelText('Upload files'), new File(['png'], 'broken.png', { type: 'image/png' }));
    expect(await within(notifications).findByText('Overlay action failed: Unsupported overlay file.')).toBeTruthy();
    expect(files()).toHaveLength(4);

    await userEvent.click(within(library).getByRole('button', { name: 'Use file' }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'File library' })).toBeNull());
    expect(screen.getByAltText('new.png')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Change file' })).toBeTruthy();
    expect(received.filter((request) => request.path === '/overlay/assets').map((request) => request.body)).toEqual(['new.png', 'broken.png']);
  });

  it('drags a video box across the canvas like an image', async () => {
    mockSession();
    mockOverlayEditor();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');

    await userEvent.click(await screen.findByRole('button', { name: 'Follow' }));
    await addElement('Image, audio, or video');
    await userEvent.click(screen.getByRole('button', { name: 'Choose a file' }));
    const library = await screen.findByRole('dialog', { name: 'File library' });
    await userEvent.click(within(library).getByRole('button', { name: 'alert.webm' }));
    await userEvent.click(within(library).getByRole('button', { name: 'Use file' }));

    const canvas = document.querySelector<HTMLElement>('[data-overlay-canvas]')!;
    // Drawn at the canvas resolution, so a pixel on screen is a pixel of the layout.
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 1920, bottom: 1080, width: 1920, height: 1080, toJSON: () => ({}) });
    const video = (await within(canvas).findByLabelText('alert.webm')).querySelector('video')!;
    expect(video.hasAttribute('controls')).toBe(false);
    const x = screen.getByLabelText('alert.webm X') as HTMLInputElement;
    const y = screen.getByLabelText('alert.webm Y') as HTMLInputElement;
    const start = { x: Number(x.value), y: Number(y.value) };

    fireEvent.pointerDown(video, { button: 0, pointerId: 1, clientX: 500, clientY: 500 });
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 400, clientY: 450 });
    fireEvent.pointerUp(canvas, { pointerId: 1 });
    await waitFor(() => expect({ x: Number(x.value), y: Number(y.value) }).toEqual({ x: start.x - 100, y: start.y - 50 }));
  });

  it('mutes and unmutes a volume, bringing back the last one', async () => {
    mockSession();
    const received = mockOverlayEditor();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');

    await userEvent.click(await screen.findByRole('button', { name: 'Follow' }));
    await addElement('Image, audio, or video');
    await userEvent.click(screen.getByRole('button', { name: 'Choose a file' }));
    const library = await screen.findByRole('dialog', { name: 'File library' });
    await userEvent.click(within(library).getByRole('button', { name: 'alert.mp3' }));
    await userEvent.click(within(library).getByRole('button', { name: 'Use file' }));

    fireEvent.change(await screen.findByRole('slider', { name: 'Volume: 100%' }), { target: { value: '40' } });
    await userEvent.click(screen.getByRole('button', { name: 'Mute' }));
    expect((screen.getByRole('slider', { name: 'Volume: 0%' }) as HTMLInputElement).value).toBe('0');
    expect(screen.getByRole('button', { name: 'Unmute' }).getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(screen.getByRole('button', { name: 'Unmute' }));
    expect((screen.getByRole('slider', { name: 'Volume: 40%' }) as HTMLInputElement).value).toBe('40');

    await userEvent.click(screen.getByRole('button', { name: 'Mute' }));
    await userEvent.click(screen.getByRole('button', { name: 'Save elements' }));
    await waitFor(() => expect(received).toContainEqual(expect.objectContaining({
      path: '/overlay/triggers',
      body: expect.objectContaining({ elements: [expect.objectContaining({ assetId: 14, config: expect.objectContaining({ volume: 0 }) })] }),
    })));

    // Speech has its own mute.
    await addElement('Text');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Read aloud (TTS)' }));
    await userEvent.click(screen.getByRole('button', { name: 'Mute' }));
    expect(screen.getByRole('slider', { name: 'TTS volume: 0%' })).toBeTruthy();
  });

  it('asks before leaving a trigger with unsaved changes', async () => {
    mockSession();
    mockOverlayEditor();
    network.use(http.get('/api/channels/00000000-0000-4000-8000-000000000001/overlay/catalog', () => HttpResponse.json([
      { key: 'eventsub:onfollow', trigger: { sourceType: 'eventsub', eventKey: 'onfollow' }, label: 'onfollow' },
      { key: 'builtin:help', trigger: { sourceType: 'builtin', command: 'help' }, label: '!help', aliases: ['!help'] },
    ])));
    renderApp('/channels/00000000-0000-4000-8000-000000000001/overlay');

    await userEvent.click(await screen.findByRole('button', { name: 'Follow' }));
    expect(screen.queryByText('Unsaved changes')).toBeNull();
    await addElement('Image, audio, or video');
    expect(screen.getByText('Unsaved changes')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: '!help' }));
    const ask = await screen.findByRole('alertdialog', { name: 'Discard the unsaved changes?' });
    await userEvent.click(within(ask).getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByRole('button', { name: 'Follow' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Edit element 1' })).toBeTruthy();

    // The way back to the list (narrow windows) asks too.
    await userEvent.click(screen.getByRole('button', { name: 'Commands and events' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Keep editing' }));

    await userEvent.click(screen.getByRole('button', { name: '!help' }));
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '!help' }).getAttribute('aria-pressed')).toBe('true'));
    expect(screen.queryByText('Unsaved changes')).toBeNull();
    expect(screen.queryByRole('alertdialog')).toBeNull();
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
    network.use(http.get('/api/channels/00000000-0000-4000-8000-000000000001/export', () => new HttpResponse('PK-archive', {
      headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="streamer.zip"' },
    })));
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => { blobs.push(blob as Blob); return 'blob:export'; });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const clicked: HTMLAnchorElement[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicked.push(this); });
    renderApp('/channels/00000000-0000-4000-8000-000000000001/data');

    await userEvent.click(await screen.findByRole('button', { name: 'Download export' }));
    await waitFor(() => expect(clicked).toHaveLength(1));
    expect(clicked[0]!.download).toBe('streamer.zip');
    expect(clicked[0]!.href).toBe('blob:export');
    expect(await blobs[0]!.text()).toBe('PK-archive');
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
    expect(received).toEqual([{ method: 'POST', path: '/import', body: { type: 'application/octet-stream', text: JSON.stringify(EXPORTED) } }]);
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
      method: 'POST', path: '/import?replaceCommands=true', body: { type: 'application/octet-stream', text: JSON.stringify(commandFile) },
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
    expect(received).toEqual([{ method: 'POST', path: '/import?replaceCommands=true', body: { type: 'application/octet-stream', text: JSON.stringify(EXPORTED) } }]);
  });

  it('sends a ZIP archive as it is and shows the server\'s error', async () => {
    mockSession();
    const received = mockImport(() => HttpResponse.json({ statusCode: 400, message: 'commands must be a list.' }, { status: 400 }));
    renderApp('/channels/00000000-0000-4000-8000-000000000001/data');
    await userEvent.upload(await screen.findByLabelText('Export file'), new File(['PK-archive'], 'streamer.zip', { type: 'application/zip' }));
    await userEvent.click(screen.getByRole('button', { name: 'Import' }));
    expect((await screen.findByRole('alert')).textContent).toBe('commands must be a list.');
    expect(received).toEqual([{ method: 'POST', path: '/import', body: { type: 'application/octet-stream', text: 'PK-archive' } }]);
  });

  it('is only for the broadcaster', async () => {
    mockSession();
    renderApp('/channels/00000000-0000-4000-8000-000000000007/data');
    expect(await screen.findByRole('heading', { name: 'Only the broadcaster' })).toBeTruthy();
  });
});
