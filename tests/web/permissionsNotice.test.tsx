import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockSession, mockStatus, network, renderApp, SESSION } from './helpers';

const [OWN, MODERATED] = SESSION.channels.map(({ id }) => id);

/** Answers what the logins lack and records the channels it was asked for. */
const mockMissing = (missing: string[]) => {
  const asked: string[] = [];
  network.use(http.get('/api/channels/:channelId/login-permissions', ({ params }) => {
    asked.push(String(params.channelId));
    return HttpResponse.json({ missing });
  }));
  return asked;
};

const openNotice = async () => {
  await userEvent.click(await screen.findByRole('button', { name: 'Permissions missing' }));
  return screen.findByRole('dialog', { name: 'New features need permissions' });
};

afterEach(() => { vi.restoreAllMocks(); });

describe('the notice of missing permissions', () => {
  it('is not there when nothing is missing or the server fails', async () => {
    mockSession();
    mockStatus();
    const asked = mockMissing([]);
    const first = renderApp(`/channels/${OWN}`);
    await waitFor(() => expect(asked).toEqual([OWN]));
    expect(screen.queryByRole('button', { name: 'Permissions missing' })).toBeNull();
    first.unmount();

    const failed = vi.fn(() => HttpResponse.json({ message: 'x' }, { status: 500 }));
    network.use(http.get('/api/channels/:channelId/login-permissions', failed));
    renderApp(`/channels/${OWN}`);
    await waitFor(() => expect(failed).toHaveBeenCalled());
    await screen.findByRole('heading', { level: 1, name: 'streamer' });
    expect(screen.queryByRole('button', { name: 'Permissions missing' })).toBeNull();
  });

  it('is not asked for in a channel the person moderates', async () => {
    mockSession();
    mockStatus();
    const asked = mockMissing(['broadcaster']);
    renderApp(`/channels/${MODERATED}`);
    await screen.findByRole('heading', { level: 1, name: 'friend' });
    expect(asked).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Permissions missing' })).toBeNull();
  });

  it('logs the broadcaster out and sends them to the Twitch login, back to the same page', async () => {
    mockSession();
    mockStatus();
    mockMissing(['broadcaster']);
    const steps: string[] = [];
    network.use(http.post('/api/session/logout', () => { steps.push('logout'); return new HttpResponse(null, { status: 204 }); }));
    vi.spyOn(window.location, 'assign').mockImplementation((url) => { steps.push(String(url)); });
    renderApp(`/channels/${OWN}`);

    const modal = await openNotice();
    expect(within(modal).getByText('Your account (streamer)')).toBeTruthy();
    expect(within(modal).queryByText('The bot (botty)')).toBeNull();
    await userEvent.click(within(modal).getByRole('button', { name: 'Log in again' }));
    await waitFor(() => expect(steps).toHaveLength(2));
    expect(steps[0]).toBe('logout');
    expect(steps[1]).toMatch(/^\/auth\/twitch\/panel\?returnTo=%2F/);
  });

  it('sends to the Bot page when it is the bot, and says both when both lack them', async () => {
    mockSession();
    mockStatus();
    mockMissing(['broadcaster', 'bot']);
    const { history } = renderApp(`/channels/${OWN}`);

    const modal = await openNotice();
    expect(within(modal).getByText('Your account (streamer)')).toBeTruthy();
    expect(within(modal).getByText('The bot (botty)')).toBeTruthy();
    await userEvent.click(within(modal).getByRole('link', { name: 'Go to Bot' }));
    await waitFor(() => expect(history.location.pathname).toBe(`/channels/${OWN}/bot`));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
