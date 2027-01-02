import { QueryClient } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { EditorView } from '@codemirror/view';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse, ws } from 'msw';
import { setupServer } from 'msw/node';
import { vi } from 'vitest';
import type { PanelEvent } from '@runge-bot/contracts/events';
import type { ChannelSettings, ChannelStatus } from '@runge-bot/contracts/channels';
import type { PanelTelemetry, Session } from '@runge-bot/contracts/session';
import { createQueryClient } from '../../apps/web/src/api/queryClient';
import { LEGAL_VERSION } from '../../apps/web/src/about/aboutInfo';
import { App } from '../../apps/web/src/app';

/** The panel's events WebSocket, at the host the tests run on (happy-dom's location). */
export const panelEvents = ws.link('ws://localhost:3000/api/events');

/** The settings of a channel that changed none: no AI server. */
export const DEFAULT_SETTINGS: ChannelSettings = {
  allowModAdminCommands: false, aiUrl: '', aiHelperEnabled: true, aiChatEnabled: true, aiChatLanguage: 'en', aiModel: '', aiMemoryMessages: 5,
  aiCooldownSeconds: 5, aiTrigger: '', allowModPanel: false,
};

/**
 * The panel API, mocked per test with network.use(...). Unhandled requests fail the test. Every page of a
 * broadcaster reads the settings (the AI helper's button) and the permissions of the logins (the menu's notice), and the
 * home page reads what the channel has, so they have an answer here: that of a new channel.
 */
export const network = setupServer(
  panelEvents.addEventListener('connection', () => undefined),
  http.get('/api/channels/:channelId/settings', () => HttpResponse.json({ settings: DEFAULT_SETTINGS, stored: {}, aiApiKey: false })),
  http.get('/api/channels/:channelId/discord', () => HttpResponse.json({ channels: [], shareSummary: false, shareQuiet: false, shareWinners: false })),
  http.get('/api/channels/:channelId/discord/deleted', () => HttpResponse.json({ deleted: [] })),
  http.get('/api/channels/:channelId/login-permissions', () => HttpResponse.json({ missing: [] })),
  ...['commands', 'events', 'lists', 'timers', 'overlay/catalog']
    .map((resource) => http.get(`/api/channels/:channelId/${resource}`, () => HttpResponse.json([]))),
  http.get('/api/channels/:channelId/variables', () => HttpResponse.json({ names: [] })),
  http.get('/api/channels/:channelId/status', () => HttpResponse.json({ running: true, online: false, paused: null })),
  http.get('/api/channels/:channelId/overlay/settings', () => HttpResponse.json({ width: 1920, height: 1080 })),
  http.get('/api/channels/:channelId/overlay/connections', () => HttpResponse.json({ alerts: false, music: null, used: false })),
);

/** Lets a test push events to the panels connected to /api/events (and close them). */
export const mockPanelEvents = () => {
  const clients: { send: (data: string) => void; close: (code?: number, reason?: string) => void }[] = [];
  network.use(panelEvents.addEventListener('connection', ({ client }) => {
    clients.push(client);
  }));
  return {
    clients,
    send: (event: PanelEvent) => clients.forEach((client) => client.send(JSON.stringify(event))),
    sendRaw: (data: string) => clients.forEach((client) => client.send(data)),
  };
};

/** GET /api/channels/:id/status of every channel. */
export const mockStatus = (status: ChannelStatus = { running: true, online: false, paused: null }) => network.use(
  http.get('/api/channels/:channelId/status', () => HttpResponse.json(status)),
);

export const SESSION: Session = {
  user: {
    id: '00000000-0000-4000-8000-000000000010', twitchId: '1001', login: 'streamer', username: 'streamer', usernameChosen: true,
    termsAcceptedVersion: LEGAL_VERSION, shareStats: true,
  },
  channels: [
    { id: '00000000-0000-4000-8000-000000000001', name: 'streamer', access: 'broadcaster', bot: 'botty', broadcasterConnected: true, ready: true },
    { id: '00000000-0000-4000-8000-000000000007', name: 'friend', access: 'moderator', bot: 'friend', broadcasterConnected: true, ready: true },
  ],
};

/** GET /api/session answers this session, or 401 with null. */
export const mockSession = (session: Session | null = SESSION, telemetry: PanelTelemetry = { enabled: false }) => network.use(
  http.get('/api/session', () => (session
    ? HttpResponse.json(session)
    : HttpResponse.json({ statusCode: 401, message: 'Log in to the panel.' }, { status: 401 }))),
  // The home's line of the last stream: none unless a test answers its own.
  http.get('/api/channels/:channelId/stream-summary', () => HttpResponse.json({ summary: null, at: 0, total: 0, photos: {} })),
  // The panel's statistics: off unless a test turns them on.
  http.get('/api/session/telemetry', () => HttpResponse.json(telemetry)),
  // What the editors show under a text; a test that looks at it answers its own.
  http.post('/api/channels/:channelId/templates/preview', () => HttpResponse.json({ preview: null, problem: null, fix: null })),
);

/** The editor of a field with variables and functions (it loads lazily), by its label. */
export const templateEditor = async (label: string): Promise<EditorView> => {
  const content = await screen.findByRole('textbox', { name: label });
  return EditorView.findFromDOM(content)!;
};

export const templateValue = async (label: string): Promise<string> => (await templateEditor(label)).state.doc.toString();

/** Replaces the whole text of the field. */
export const writeTemplate = async (label: string, text: string): Promise<void> => {
  const view = await templateEditor(label);
  act(() => view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } }));
};

/** Waits for a toast with this text: where every save, delete, and failure of the content shows. */
export const findToast = async (text: string) => within(screen.getByRole('region', { name: 'Notifications' })).findByText(text);

/** Opens the select named `label` (the panel's own, not a native one) and picks `option`. */
export const chooseOption = async (label: string | RegExp, option: string | RegExp) => {
  await userEvent.click(screen.getByLabelText(label));
  await userEvent.click(await screen.findByRole('option', { name: option }));
};

/** The panel at `path`, with a query client that does not retry (the 401 handling stays). */
export const renderApp = (path = '/') => {
  const queryClient: QueryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false, refetchOnWindowFocus: false } });
  const history = createMemoryHistory({ initialEntries: [path] });
  return { ...render(<App queryClient={queryClient} history={history} />), queryClient, history };
};

/**
 * Serves `path` (under the seeded channel's /api/channels/<id>/export/) as an export archive and
 * records the files the panel saves: their names and bytes.
 */
export const mockExportDownload = (path: string) => {
  const archive = new Uint8Array([0x50, 0x4b, 0x03, 0x04, path.length]);
  const saved: Array<{ name: string; blob: Blob }> = [];
  const blobs: Blob[] = [];
  network.use(http.get(`/api/channels/00000000-0000-4000-8000-000000000001/export/${path}`, () => new HttpResponse(archive, {
    headers: { 'Content-Type': 'application/zip' },
  })));
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => { blobs.push(blob as Blob); return `blob:${blobs.length}`; });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    saved.push({ name: this.download, blob: blobs[Number(this.href.split(':').at(-1)) - 1]! });
  });
  return { archive, saved };
};
