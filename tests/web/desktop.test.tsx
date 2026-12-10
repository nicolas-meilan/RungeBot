import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DESKTOP_BRIDGE_KEY, type DesktopBridge } from '@runge-bot/contracts/desktop';
import { mockSession, network, renderApp } from './helpers';

const SETTINGS_PATH = '/channels/00000000-0000-4000-8000-000000000001/settings';

const mockSettings = () => network.use(
  http.get('/api/channels/00000000-0000-4000-8000-000000000001/settings', () => HttpResponse.json({
    settings: { allowModAdminCommands: false, aiUrl: '', aiModel: '', aiMemoryMessages: 10, aiTrigger: '', allowModPanel: false, commandPrefix: '!' },
    stored: {},
  })),
);

/** Puts a desktop bridge in the window, as the app's preload script does. */
const installBridge = (startWithSystem = false) => {
  let enabled = startWithSystem;
  const bridge: DesktopBridge = {
    version: '9.9.9',
    platform: 'win32',
    openExternal: vi.fn(async () => undefined),
    getStartWithSystem: vi.fn(async () => enabled),
    setStartWithSystem: vi.fn(async (value: boolean) => { enabled = value; return enabled; }),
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
    const repository = screen.getByRole('link', { name: /github\.com\/nicolas-meilan\/RungeBot/ });
    expect(repository.getAttribute('href')).toBe('https://github.com/nicolas-meilan/RungeBot');
    expect(repository.getAttribute('target')).toBe('_blank');
    expect(screen.getByRole('link', { name: /PayPal/ }).getAttribute('href'))
      .toBe('https://www.paypal.com/donate/?hosted_button_id=83U8QE9H5UFMS');
    expect(screen.getByText('rungekutta')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Copy the Mercado Pago alias' })).toBeTruthy();
    expect(screen.getByText('PolyForm Noncommercial 1.0.0')).toBeTruthy();
  });

  it('shows the version of the desktop app without asking the server', async () => {
    installBridge();
    mockSession(null);
    renderApp('/about');
    expect(await screen.findByText('Version 9.9.9')).toBeTruthy();
  });

  it('is linked from the menu of the panel', async () => {
    mockSession();
    mockSettings();
    network.use(http.get('/health', () => HttpResponse.json({ status: 'ok', version: '1.2.3' })));
    const { history } = renderApp(SETTINGS_PATH);
    await userEvent.click(await screen.findByRole('link', { name: 'About RungeBot' }));
    await waitFor(() => expect(history.location.pathname).toBe('/about'));
    expect((await screen.findByRole('link', { name: 'Back to the panel' })).getAttribute('href')).toBe('/');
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

  it('does not show in a browser', async () => {
    mockSession();
    mockSettings();
    renderApp(SETTINGS_PATH);
    expect(await screen.findByRole('switch', { name: 'Moderators can use this panel' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Desktop app' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Start with the system' })).toBeNull();
  });
});
