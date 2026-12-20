import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PanelTelemetry } from '@runge-bot/contracts/session';
import { LEGAL_VERSION } from '../../apps/web/src/about/aboutInfo';
import {
  describeApiAction, posthogConfig, sanitizePanelEvent, stopPanelTelemetry,
} from '../../apps/web/src/telemetry/telemetryClient';
import { mockSession, mockStatus, network, renderApp, SESSION } from './helpers';

/** posthog-js, replaced: whether the panel loaded it, and what it did with it. */
const posthog = vi.hoisted(() => ({
  loaded: 0,
  init: vi.fn(),
  register: vi.fn(),
  capture: vi.fn(),
  captureException: vi.fn(),
  has_opted_out_capturing: vi.fn(() => false),
}));

vi.mock('posthog-js', () => {
  posthog.loaded += 1;
  return { default: posthog };
});

const SETTINGS_PATH = '/channels/00000000-0000-4000-8000-000000000001/settings';
const ENABLED: PanelTelemetry = {
  enabled: true, key: 'phc_test', host: 'https://eu.i.posthog.com', installationId: 'install-1', accountId: 'account-1',
};

const mockSettings = () => network.use(
  http.get('/api/channels/00000000-0000-4000-8000-000000000001/settings', () => HttpResponse.json({
    settings: { allowModAdminCommands: false, aiUrl: '', aiHelperEnabled: true, aiChatEnabled: true, aiChatLanguage: 'en', aiModel: '', aiMemoryMessages: 5, aiCooldownSeconds: 5, aiTrigger: '', allowModPanel: false, commandPrefix: '!' },
    stored: {},
    aiApiKey: false,
  })),
);

beforeEach(() => {
  posthog.loaded = 0;
  for (const mock of [posthog.init, posthog.register, posthog.capture, posthog.captureException, posthog.has_opted_out_capturing]) mock.mockClear();
});

afterEach(() => {
  stopPanelTelemetry();
});

describe('terms acceptance', () => {
  it('asks a new account to accept the terms, with the statistics switch on, before anything else', async () => {
    const user = { ...SESSION.user, termsAcceptedVersion: null };
    mockSession({ ...SESSION, user });
    mockStatus();
    let sent: unknown;
    network.use(http.put('/api/session/terms', async ({ request }) => {
      sent = await request.json();
      mockSession({ ...SESSION, user: { ...user, termsAcceptedVersion: LEGAL_VERSION, shareStats: false } });
      return HttpResponse.json({ termsAcceptedVersion: LEGAL_VERSION, shareStats: false });
    }));
    renderApp();
    expect(await screen.findByRole('heading', { name: 'Terms and privacy' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Terms of use' }).getAttribute('href')).toBe('https://rungebot.app/terms/');
    const accept = screen.getByRole('button', { name: 'Accept and continue' });
    expect(accept.hasAttribute('disabled')).toBe(true);
    expect(screen.queryByRole('navigation', { name: 'Panel' })).toBeNull();

    const share = screen.getByRole('switch', { name: 'Share anonymous statistics' });
    expect(share.getAttribute('aria-checked')).toBe('true');
    await userEvent.click(share);
    await userEvent.click(screen.getByRole('checkbox', { name: /I have read and accept/ }));
    await userEvent.click(accept);
    expect(await screen.findByRole('navigation', { name: 'Panel' })).toBeTruthy();
    expect(sent).toEqual({ version: LEGAL_VERSION, shareStats: false });
    expect(screen.queryByRole('heading', { name: 'Terms and privacy' })).toBeNull();
  });

  it('asks again when the terms changed, and not once they are accepted', async () => {
    mockSession({ ...SESSION, user: { ...SESSION.user, termsAcceptedVersion: '2020-01-01' } });
    renderApp();
    expect(await screen.findByRole('heading', { name: 'The terms changed' })).toBeTruthy();
  });

  it('shows the panel to an account that accepted these terms', async () => {
    mockSession();
    mockStatus();
    renderApp();
    expect(await screen.findByRole('navigation', { name: 'Panel' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Terms and privacy' })).toBeNull();
  });
});

describe('account statistics switch', () => {
  it('turns the account\'s statistics off from Settings', async () => {
    mockSession();
    mockSettings();
    let sent: unknown;
    network.use(http.put('/api/session/share-stats', async ({ request }) => {
      sent = await request.json();
      return HttpResponse.json({ termsAcceptedVersion: LEGAL_VERSION, shareStats: false });
    }));
    renderApp(SETTINGS_PATH);
    const toggle = await screen.findByRole('switch', { name: 'Share anonymous statistics of my channel' });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    await userEvent.click(toggle);
    await waitFor(() => expect(toggle.getAttribute('aria-checked')).toBe('false'));
    expect(sent).toEqual({ shareStats: false });
  });
});

describe('panel telemetry', () => {
  it('never loads posthog-js when the server says the panel does not send', async () => {
    mockSession();
    mockStatus();
    renderApp();
    expect(await screen.findByRole('navigation', { name: 'Panel' })).toBeTruthy();
    // The settings were read, and nothing was loaded.
    await new Promise((resolve) => { setTimeout(resolve, 50); });
    expect(posthog.loaded).toBe(0);
    expect(posthog.init).not.toHaveBeenCalled();
  });

  it('loads it when allowed, and sends page views by route pattern and writes without names', async () => {
    mockSession(SESSION, ENABLED);
    mockSettings();
    network.use(http.put('/api/channels/:channelId/settings/:key', () => HttpResponse.json({})));
    renderApp(SETTINGS_PATH);
    await waitFor(() => expect(posthog.init).toHaveBeenCalledOnce());
    expect(posthog.init).toHaveBeenCalledWith('phc_test', expect.objectContaining({ api_host: 'https://eu.i.posthog.com', autocapture: false }));
    expect(posthog.register).toHaveBeenCalledWith(expect.objectContaining({ channel_id: 'account-1', platform: 'twitch', mode: 'web' }));
    await waitFor(() => expect(posthog.capture).toHaveBeenCalledWith('page_viewed', { page: '/channels/$channelId/settings', language: 'en' }));

    await userEvent.click(await screen.findByRole('switch', { name: 'Moderators can use this panel' }));
    await waitFor(() => expect(posthog.capture).toHaveBeenCalledWith('panel_action', { action: 'settings/:id', method: 'PUT' }));
    for (const [, properties] of posthog.capture.mock.calls) {
      expect(JSON.stringify(properties)).not.toMatch(/00000000-0000-4000|streamer|botty/);
    }
  });
});

describe('posthog-js configuration', () => {
  it('turns off everything automatic and keeps nothing in the browser', () => {
    const config = posthogConfig(ENABLED as Extract<PanelTelemetry, { enabled: true }>, () => []);
    expect(config).toMatchObject({
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      disable_session_recording: true,
      enable_heatmaps: false,
      capture_heatmaps: false,
      capture_dead_clicks: false,
      rageclick: false,
      capture_exceptions: false,
      persistence: 'memory',
      disable_persistence: true,
      person_profiles: 'never',
      advanced_disable_flags: true,
      disable_external_dependency_loading: true,
      disable_surveys: true,
      save_referrer: false,
      opt_out_useragent_filter: true,
      bootstrap: { distinctID: 'install-1', isIdentifiedID: false },
    });
    expect(config.property_denylist).toEqual(expect.arrayContaining(['$current_url', '$pathname', '$referrer']));
  });

  it('takes out of every event the address, the title, the referrer, person properties, and known names', () => {
    const event = sanitizePanelEvent({
      properties: {
        $current_url: 'http://localhost:6789/overlay/abc', $pathname: '/overlay/abc', $host: 'localhost', $referrer: 'x', title: 'RungeBot',
        $browser: 'Chrome', page: '/channels/$channelId',
        $exception_list: [{ type: 'Error', value: 'streamer broke at /Users/nico/app' }],
      },
      $set: { email: 'a@b.c' },
      $set_once: { first: 1 },
    }, () => ['streamer']);
    expect(Object.keys(event.properties).sort()).toEqual(['$browser', '$exception_list', 'page']);
    expect(JSON.stringify(event.properties.$exception_list)).not.toMatch(/streamer|nico/);
    expect(event).not.toHaveProperty('$set');
    expect(event).not.toHaveProperty('$set_once');
  });

  it('describes a write by its known words only', () => {
    expect(describeApiAction('post', '/api/channels/uuid/commands')).toEqual({ action: 'commands', method: 'POST' });
    expect(describeApiAction('PUT', '/api/channels/uuid/commands/%21hola/defaults')).toEqual({ action: 'commands/:id/defaults', method: 'PUT' });
    expect(describeApiAction('DELETE', '/api/channels/uuid/events/powerup/Mi%20premio')).toEqual({ action: 'events/powerup/:id', method: 'DELETE' });
    expect(describeApiAction('POST', '/api/channels/uuid/import?replaceCommands=true')).toEqual({ action: 'import', method: 'POST' });
    expect(describeApiAction('PUT', '/api/session/username')).toBeUndefined();
  });
});
