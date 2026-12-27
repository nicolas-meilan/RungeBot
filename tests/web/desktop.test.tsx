import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DESKTOP_BRIDGE_KEY, type DesktopBridge, type UpdateState } from '@runge-bot/contracts/desktop';
import { legalPageUrl } from '../../apps/web/src/about/aboutInfo';
import { mockSession, network, renderApp } from './helpers';

const SETTINGS_PATH = '/channels/00000000-0000-4000-8000-000000000001/settings';

const mockSettings = () => network.use(
  http.get('/api/channels/00000000-0000-4000-8000-000000000001/settings', () => HttpResponse.json({
    settings: { allowModAdminCommands: false, aiUrl: '', aiHelperEnabled: true, aiChatEnabled: true, aiChatLanguage: 'en', aiModel: '', aiMemoryMessages: 5, aiCooldownSeconds: 5, aiTrigger: '', allowModPanel: false },
    stored: {},
    aiApiKey: false,
  })),
);

const RELEASE_URL = 'https://github.com/nicolas-meilan/RungeBot/releases/tag/v1.2.0';

/** Puts a desktop bridge in the window, as the app's preload script does. `emitUpdate` plays the main process. */
const installBridge = (startWithSystem = false, update: UpdateState = { status: 'none' }, changes: Partial<DesktopBridge> = {}) => {
  let enabled = startWithSystem;
  let telemetry = true;
  let keepRunning = true;
  const listeners = new Set<(state: UpdateState) => void>();
  const bridge: DesktopBridge & { emitUpdate: (state: UpdateState) => void } = {
    version: '9.9.9',
    platform: 'win32',
    startWithSystem: 'switch',
    openExternal: vi.fn(async () => undefined),
    getStartWithSystem: vi.fn(async () => enabled),
    setStartWithSystem: vi.fn(async (value: boolean) => { enabled = value; return enabled; }),
    openStartupSettings: vi.fn(async () => undefined),
    getUpdate: vi.fn(async () => update),
    onUpdate: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    installUpdate: vi.fn(async () => undefined),
    cancelUpdate: vi.fn(async () => undefined),
    getTelemetry: vi.fn(async () => telemetry),
    setTelemetry: vi.fn(async (value: boolean) => { telemetry = value; return telemetry; }),
    getKeepRunningOnClose: vi.fn(async () => keepRunning),
    setKeepRunningOnClose: vi.fn(async (value: boolean) => { keepRunning = value; return keepRunning; }),
    setUnsavedChanges: vi.fn(async () => undefined),
    onCloseRequested: () => () => undefined,
    confirmClose: vi.fn(async () => undefined),
    setListening: vi.fn(async () => undefined),
    takeListening: vi.fn(async () => null),
    emitUpdate: (state) => { listeners.forEach((listener) => listener(state)); },
    ...changes,
  };
  (window as unknown as Record<string, unknown>)[DESKTOP_BRIDGE_KEY] = bridge;
  return bridge;
};

afterEach(() => {
  delete (window as unknown as Record<string, unknown>)[DESKTOP_BRIDGE_KEY];
});

describe('about', () => {
  it('opens without a session and shows the version the server runs, the contact, and the links', async () => {
    mockSession(null);
    network.use(http.get('/health', () => HttpResponse.json({ status: 'ok', version: '1.2.3' })));
    renderApp('/about');
    expect(await screen.findByRole('heading', { name: 'RungeBot' })).toBeTruthy();
    expect(await screen.findByText('Version 1.2.3')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'sebastian.nicolas.meilan@gmail.com' }).getAttribute('href'))
      .toBe('mailto:sebastian.nicolas.meilan@gmail.com');
    const website = screen.getByRole('link', { name: /rungebot\.app/ });
    expect(website.getAttribute('href')).toBe('https://rungebot.app/');
    expect(screen.getByRole('link', { name: 'Discord' }).getAttribute('href')).toBe('https://discord.gg/6Vx6qrYN4Y');
    expect(website.getAttribute('target')).toBe('_blank');
    const repository = screen.getByRole('link', { name: /github\.com\/nicolas-meilan\/RungeBot/ });
    expect(repository.getAttribute('href')).toBe('https://github.com/nicolas-meilan/RungeBot');
    expect(repository.getAttribute('target')).toBe('_blank');
    expect(screen.getByRole('link', { name: /PayPal/ }).getAttribute('href'))
      .toBe('https://www.paypal.com/donate/?hosted_button_id=83U8QE9H5UFMS');
    expect(screen.getByText('rungekutta')).toBeTruthy();
    expect(screen.getByText(/Mercado Pago alias \(Argentina only\)/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy the Mercado Pago alias' })).toBeTruthy();
    expect(screen.getByText('PolyForm Noncommercial 1.0.0')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Terms of use' }).getAttribute('href')).toBe('https://rungebot.app/terms/');
    expect(screen.getByRole('link', { name: 'Privacy policy' }).getAttribute('href')).toBe('https://rungebot.app/privacy/');
  });

  it('links the terms and the privacy policy in the panel\'s language', () => {
    expect(legalPageUrl('terms', 'es')).toBe('https://rungebot.app/es/terms/');
    expect(legalPageUrl('privacy', 'es-AR')).toBe('https://rungebot.app/es/privacy/');
    expect(legalPageUrl('privacy', 'en')).toBe('https://rungebot.app/privacy/');
    expect(legalPageUrl('terms', undefined)).toBe('https://rungebot.app/terms/');
  });

  it('shows the version of the desktop app without asking the server', async () => {
    installBridge();
    mockSession(null);
    renderApp('/about');
    expect(await screen.findByText('Version 9.9.9')).toBeTruthy();
  });

  it('opens as a dialog from the menu of the panel, which stays on the same page', async () => {
    mockSession();
    mockSettings();
    network.use(http.get('/health', () => HttpResponse.json({ status: 'ok', version: '1.2.3' })));
    const { history } = renderApp(SETTINGS_PATH);
    await userEvent.click(await screen.findByRole('button', { name: /^Account menu of / }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'About RungeBot' }));
    const dialog = await screen.findByRole('dialog', { name: 'RungeBot' });
    expect(await within(dialog).findByText('Version 1.2.3')).toBeTruthy();
    expect(history.location.pathname).toBe(SETTINGS_PATH);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('shows the panel with the dialog over it when /about opens with a session', async () => {
    mockSession();
    network.use(http.get('/health', () => HttpResponse.json({ status: 'ok', version: '1.2.3' })));
    const { history } = renderApp('/about');
    expect(await screen.findByRole('dialog', { name: 'RungeBot' })).toBeTruthy();
    await waitFor(() => expect(history.location.pathname).not.toBe('/about'));
    // The panel stays behind the dialog (hidden from assistive technology while it is open).
    expect(screen.getByRole('navigation', { name: 'Panel', hidden: true })).toBeTruthy();
  });
});

describe('donations', () => {
  it('opens from the heart after the way into the panel in the documentation, without a session', async () => {
    mockSession(null);
    renderApp('/docs/start');
    const heart = await screen.findByRole('button', { name: 'Donate' });
    const logIn = screen.getByRole('link', { name: 'Log in' });
    expect(logIn.compareDocumentPosition(heart) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await userEvent.click(heart);
    expect(await screen.findByRole('dialog', { name: 'Support RungeBot' })).toBeTruthy();
  });

  it('opens from the heart next to the guide, with PayPal first and the Mercado Pago alias to copy', async () => {
    mockSession();
    mockSettings();
    renderApp(SETTINGS_PATH);
    await userEvent.click(await screen.findByRole('button', { name: 'Donate' }));
    const dialog = await screen.findByRole('dialog', { name: 'Support RungeBot' });
    const payPal = within(dialog).getByRole('link', { name: /PayPal/ });
    expect(payPal.getAttribute('href')).toBe('https://www.paypal.com/donate/?hosted_button_id=83U8QE9H5UFMS');
    const alias = within(dialog).getByText('rungekutta');
    expect(payPal.compareDocumentPosition(alias) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Copy the Mercado Pago alias' })).toBeTruthy();
  });

  it('goes after every other action of the page', async () => {
    mockSession();
    network.use(http.get('/api/channels/00000000-0000-4000-8000-000000000001/commands', () => HttpResponse.json({ commands: [] })));
    renderApp('/channels/00000000-0000-4000-8000-000000000001/commands');
    const heart = await screen.findByRole('button', { name: 'Donate' });
    expect(heart.parentElement?.lastElementChild).toBe(heart);
    expect(within(heart.parentElement!).getByRole('link', { name: /New command/ })).toBeTruthy();
  });
});

describe('desktop settings', () => {
  it('turns starting with the system on and off in the app', async () => {
    const bridge = installBridge(false);
    mockSession();
    mockSettings();
    renderApp(SETTINGS_PATH);
    const toggle = await screen.findByRole('switch', { name: 'Start with the system' });
    await waitFor(() => expect(toggle.hasAttribute('disabled')).toBe(false));
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    await userEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('true'));
    expect(bridge.setStartWithSystem).toHaveBeenCalledWith(true);
  });

  it('opens Windows\' startup settings in the Microsoft Store app, which cannot turn it on by itself', async () => {
    const bridge = installBridge(false, { status: 'none' }, { startWithSystem: 'settings' });
    mockSession();
    mockSettings();
    renderApp(SETTINGS_PATH);
    const open = await screen.findByRole('button', { name: /Open Windows settings/ });
    expect(screen.getByText('Start with the system')).toBeTruthy();
    expect(screen.queryByRole('switch', { name: 'Start with the system' })).toBeNull();
    await userEvent.click(open);
    expect(bridge.openStartupSettings).toHaveBeenCalled();
    expect(bridge.getStartWithSystem).not.toHaveBeenCalled();
  });

  it('keeps running when closed by default, and turns it off so closing quits', async () => {
    const bridge = installBridge(false);
    mockSession();
    mockSettings();
    renderApp(SETTINGS_PATH);
    const toggle = await screen.findByRole('switch', { name: 'Keep running when closed' });
    await waitFor(() => expect(toggle.hasAttribute('disabled')).toBe(false));
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    await userEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'));
    expect(bridge.setKeepRunningOnClose).toHaveBeenCalledWith(false);
  });

  it('turns the installation\'s statistics off and on in the privacy card', async () => {
    const bridge = installBridge(false);
    mockSession();
    mockSettings();
    renderApp(SETTINGS_PATH);
    const privacy = await screen.findByRole('region', { name: 'Privacy' });
    const toggle = await within(privacy).findByRole('switch', { name: 'Anonymous statistics of the app' });
    await waitFor(() => expect(toggle.hasAttribute('disabled')).toBe(false));
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    await userEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'));
    expect(bridge.setTelemetry).toHaveBeenCalledWith(false);
  });

  it('does not show in a browser', async () => {
    mockSession();
    mockSettings();
    renderApp(SETTINGS_PATH);
    expect(await screen.findByRole('switch', { name: 'Moderators can use this panel' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Desktop app' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Start with the system' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Keep running when closed' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Anonymous statistics of the app' })).toBeNull();
  });
});

describe('desktop update', () => {
  it('marks the logo when a newer release is out, and offers it and follows its download in a modal', async () => {
    const bridge = installBridge(false, { status: 'available', version: '1.2.0', releaseUrl: RELEASE_URL, canInstall: true });
    mockSession();
    mockSettings();
    renderApp(SETTINGS_PATH);
    const [badge] = await screen.findAllByRole('button', { name: 'RungeBot 1.2.0 is available' });
    expect(within(badge).getByText('New')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();

    await userEvent.click(badge);
    const offer = within(await screen.findByRole('dialog', { name: 'There is a new version' }));
    expect(offer.getByText('RungeBot 1.2.0 is out. You have 9.9.9.')).toBeTruthy();
    expect(offer.getByRole('link', { name: /See what's new/ }).getAttribute('href')).toBe(RELEASE_URL);
    await userEvent.click(offer.getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await userEvent.click(badge);
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Update and restart' }));
    expect(bridge.installUpdate).toHaveBeenCalled();

    act(() => bridge.emitUpdate({ status: 'downloading', version: '1.2.0', releaseUrl: RELEASE_URL, percent: 40 }));
    const download = within(await screen.findByRole('dialog', { name: 'Downloading RungeBot 1.2.0' }));
    expect(download.getByRole('status').textContent).toBe('40%');
    expect((download.getByRole('progressbar', { name: 'Download progress' }) as HTMLProgressElement).value).toBe(40);
    await userEvent.click(download.getByRole('button', { name: 'Cancel' }));
    expect(bridge.cancelUpdate).toHaveBeenCalled();

    act(() => bridge.emitUpdate({ status: 'failed', version: '1.2.0', releaseUrl: RELEASE_URL, message: 'connection reset' }));
    const failed = within(await screen.findByRole('dialog', { name: 'The update to 1.2.0 failed' }));
    expect(failed.getByText('connection reset')).toBeTruthy();
    await userEvent.click(failed.getByRole('button', { name: 'Retry' }));
    expect(bridge.installUpdate).toHaveBeenCalledTimes(2);
  });

  it('offers only the download when the app cannot install it, and nothing without a newer release', async () => {
    installBridge(false, { status: 'available', version: '1.2.0', releaseUrl: RELEASE_URL, canInstall: false });
    mockSession();
    mockSettings();
    const { unmount } = renderApp(SETTINGS_PATH);
    const [badge] = await screen.findAllByRole('button', { name: 'RungeBot 1.2.0 is available' });
    await userEvent.click(badge);
    expect(await screen.findByRole('button', { name: 'Download' })).toBeTruthy();
    unmount();

    installBridge();
    renderApp(SETTINGS_PATH);
    expect(await screen.findByRole('switch', { name: 'Start with the system' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /is available/ })).toBeNull();
  });

  it('does not show in a browser', async () => {
    mockSession();
    mockSettings();
    renderApp(SETTINGS_PATH);
    expect(await screen.findByRole('switch', { name: 'Moderators can use this panel' })).toBeTruthy();
    expect(screen.queryByText(/is available/)).toBeNull();
  });
});
