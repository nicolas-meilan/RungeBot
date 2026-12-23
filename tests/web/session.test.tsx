import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { mockSession, mockStatus, network, renderApp, SESSION } from './helpers';

describe('session', () => {
  it('shows only the Twitch login (and the documentation) without a session, coming back to the same page', async () => {
    mockSession(null);
    window.history.replaceState(null, '', '/channels/00000000-0000-4000-8000-000000000001?tab=x');
    renderApp('/channels/00000000-0000-4000-8000-000000000001?tab=x');
    const login = await screen.findByRole('link', { name: 'Log in with Twitch' });
    expect(login.getAttribute('href')).toBe(`/auth/twitch/panel?returnTo=${encodeURIComponent('/channels/00000000-0000-4000-8000-000000000001?tab=x')}`);
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['Log in with Twitch', 'Documentation']);
  });

  it('says why the last login failed, in the language of the panel, beside the button to try again', async () => {
    mockSession(null);
    renderApp(`/setup?loginError=${encodeURIComponent('Twitch did not authorize the panel login: The user denied you access.')}`);
    expect((await screen.findByRole('alert')).textContent).toBe('Twitch did not authorize the login. If you cancelled it, try again.');
    expect(screen.getByRole('link', { name: 'Log in with Twitch' })).toBeTruthy();
  });

  it('leaves the login when the tab comes back after logging in from another tab', async () => {
    mockSession(null);
    mockStatus();
    renderApp('/channels/00000000-0000-4000-8000-000000000001');
    await screen.findByRole('link', { name: 'Log in with Twitch' });
    mockSession();
    window.dispatchEvent(new Event('visibilitychange'));
    expect(await screen.findByRole('navigation', { name: 'Panel' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Log in with Twitch' })).toBeNull();
  });

  it('asks a new account for its username before anything else', async () => {
    const user = { ...SESSION.user, username: 'user_1a2b3c4d', usernameChosen: false };
    mockSession({ ...SESSION, user });
    mockStatus();
    let sent: unknown;
    network.use(http.put('/api/session/username', async ({ request }) => {
      sent = await request.json();
      mockSession({ ...SESSION, user: { ...user, username: 'new_name', usernameChosen: true } });
      return HttpResponse.json({ username: 'new_name', usernameChosen: true });
    }));
    renderApp();
    await userEvent.type(await screen.findByLabelText('Username'), ' new_name ');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    const nav = await screen.findByRole('navigation', { name: 'Panel' });
    expect(nav.textContent).toContain('new_name');
    expect(screen.queryByLabelText('Username')).toBeNull();
    expect(sent).toEqual({ username: 'new_name' });
  });

  it('shows why a username was refused', async () => {
    mockSession({ ...SESSION, user: { ...SESSION.user, usernameChosen: false } });
    network.use(http.put('/api/session/username', () => HttpResponse.json(
      { statusCode: 400, message: 'That username is taken.' }, { status: 400 },
    )));
    renderApp();
    await userEvent.type(await screen.findByLabelText('Username'), 'taken');
    await userEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect((await screen.findByRole('alert')).textContent).toBe('That username is taken.');
    expect(screen.getByLabelText('Username').getAttribute('aria-invalid')).toBe('true');
  });

  it('logs out back to the login', async () => {
    mockSession();
    mockStatus();
    let loggedOut = false;
    network.use(http.post('/api/session/logout', () => {
      loggedOut = true;
      return new HttpResponse(null, { status: 204 });
    }));
    renderApp();
    await userEvent.click(await screen.findByRole('button', { name: /^Account menu of / }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Log out' }));
    const confirmation = await screen.findByRole('alertdialog', { name: 'Log out?' });
    expect(loggedOut).toBe(false);
    await userEvent.click(within(confirmation).getByRole('button', { name: 'Log out' }));
    expect(await screen.findByRole('link', { name: 'Log in with Twitch' })).toBeTruthy();
    expect(loggedOut).toBe(true);
  });

  it('keeps the session when logout is cancelled', async () => {
    mockSession();
    mockStatus();
    let loggedOut = false;
    network.use(http.post('/api/session/logout', () => {
      loggedOut = true;
      return new HttpResponse(null, { status: 204 });
    }));
    renderApp();
    await userEvent.click(await screen.findByRole('button', { name: /^Account menu of / }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Log out' }));
    const confirmation = await screen.findByRole('alertdialog', { name: 'Log out?' });
    await userEvent.click(within(confirmation).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(loggedOut).toBe(false);
    expect(screen.getByRole('navigation', { name: 'Panel' })).toBeTruthy();
  });

  it('goes back to the login when a request finds the session ended', async () => {
    mockSession();
    mockStatus();
    const { queryClient } = renderApp();
    await screen.findByRole('button', { name: /^Account menu of / });
    mockSession(null);
    network.use(http.get('/api/anything', () => HttpResponse.json({ message: 'Log in to the panel.' }, { status: 401 })));
    const { apiRequest } = await import('../../apps/web/src/api/apiClient');
    await queryClient.fetchQuery({ queryKey: ['anything'], queryFn: () => apiRequest('/api/anything') }).catch(() => undefined);
    await waitFor(() => expect(screen.getByRole('link', { name: 'Log in with Twitch' })).toBeTruthy());
  });

  it('says when the server cannot be reached', async () => {
    network.use(http.get('/api/session', () => HttpResponse.error()));
    renderApp();
    expect((await screen.findByRole('alert')).textContent).toContain('Could not reach the server');
  });
});
