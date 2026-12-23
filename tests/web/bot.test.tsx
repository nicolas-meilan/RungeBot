import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Session } from '@runge-bot/contracts/session';
import { http, HttpResponse } from 'msw';
import { mockSession, mockStatus, network, renderApp, SESSION } from './helpers';

const loginParams = (link: HTMLElement) => Object.fromEntries(new URL(link.getAttribute('href')!, 'http://localhost').searchParams);
const withOwnChannel = (changes: Partial<Session['channels'][number]>): Session => ({
  ...SESSION,
  channels: [{ ...SESSION.channels[0]!, ...changes }, SESSION.channels[1]!],
});

describe('bot page', () => {
  it('shows the bot of the channel and changes it with a Twitch login that comes back here', async () => {
    mockSession();
    mockStatus({ running: true, online: false, paused: null });
    renderApp('/channels/00000000-0000-4000-8000-000000000001/bot');
    const account = await screen.findByRole('region', { name: 'Bot account' });
    expect(within(account).getByText('botty')).toBeTruthy();
    expect(within(account).getByText('A separate account')).toBeTruthy();
    expect(within(account).getByText('Logged in')).toBeTruthy();
    expect(await within(account).findByText('Bot running')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Bot' }).getAttribute('aria-current')).toBe('page');
    // Every page's header stays still above the part that scrolls.
    const header = screen.getByTestId('page-header');
    expect(screen.getByTestId('page-scroll').contains(header)).toBe(false);
    expect(screen.getByRole('main').contains(header)).toBe(true);
    // The fade under the header grows as the page scrolls.
    const scroller = screen.getByTestId('page-scroll');
    expect(scroller.style.getPropertyValue('--scroll')).toBe('');
    scroller.scrollTop = 20;
    fireEvent.scroll(scroller);
    expect(scroller.style.getPropertyValue('--scroll')).toBe('20px');

    const change = screen.getByRole('region', { name: 'Change the bot' });
    const login = within(change).getByLabelText('Bot\'s Twitch login') as HTMLInputElement;
    expect(login.value).toBe('botty');
    await userEvent.clear(login);
    await userEvent.type(login, 'otrobot');
    expect(loginParams(within(change).getByRole('link', { name: 'Log in the bot with Twitch' })))
      .toEqual({ role: 'bot', username: 'otrobot', channel: 'streamer', returnTo: '/channels/00000000-0000-4000-8000-000000000001/bot' });
  });

  it('says when the bot is the broadcaster\'s own account or has to log in again', async () => {
    mockSession(withOwnChannel({ bot: 'streamer', ready: false }));
    mockStatus({ running: false, online: false, paused: null });
    renderApp('/channels/00000000-0000-4000-8000-000000000001/bot?loginError=The+login+of+streamer+did+not+grant%3A+chat%3Aread.');
    const account = await screen.findByRole('region', { name: 'Bot account' });
    expect(within(account).getByText('Your own account')).toBeTruthy();
    expect(within(account).getByText('Has to log in again')).toBeTruthy();
    const change = screen.getByRole('region', { name: 'Change the bot' });
    expect(within(change).getByRole('alert').textContent).toBe('Some Twitch permissions are missing. Try again and accept all of them.');
    expect(within(change).getByText(/Your own account will be the bot/)).toBeTruthy();
  });

  it('says the bot waits for the channel when the broadcaster is not connected', async () => {
    mockSession(withOwnChannel({ broadcasterConnected: false, ready: false }));
    mockStatus({ running: false, online: false, paused: null });
    renderApp('/channels/00000000-0000-4000-8000-000000000001/bot');
    const account = await screen.findByRole('region', { name: 'Bot account' });
    expect(within(account).getByText('Waiting for your channel to connect')).toBeTruthy();
    expect(screen.queryByText(/has to log in again before it can run the channel/)).toBeNull();
  });

  it('asks a channel without a bot to choose one', async () => {
    mockSession(withOwnChannel({ bot: null, ready: false }));
    mockStatus({ running: false, online: false, paused: null });
    renderApp('/channels/00000000-0000-4000-8000-000000000001/bot');
    expect(await screen.findByText('This channel has no bot yet.')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Choose the bot' })).toBeTruthy();
  });

  it('is only for the broadcaster', async () => {
    mockSession();
    mockStatus();
    renderApp('/channels/00000000-0000-4000-8000-000000000007/bot');
    expect(await screen.findByRole('heading', { name: 'Only the broadcaster' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Bot' })).toBeNull();
  });

  it('pauses the bot and resumes it', async () => {
    mockSession();
    mockStatus({ running: true, online: false, paused: null });
    const actions: string[] = [];
    network.use(http.post('/api/channels/:channelId/status/:action', ({ params }) => {
      actions.push(String(params.action));
      return HttpResponse.json({ running: params.action === 'resume', online: false, paused: params.action === 'pause' ? 'manual' : null });
    }));
    renderApp('/channels/00000000-0000-4000-8000-000000000001/bot');
    const pause = await screen.findByRole('region', { name: 'Pause the bot' });
    await userEvent.click(await within(pause).findByRole('button', { name: 'Pause the bot' }));
    expect(await within(pause).findByText(/It stays paused, even after a restart/)).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Bot account' })).getByText('Bot paused')).toBeTruthy();

    await userEvent.click(within(pause).getByRole('button', { name: 'Resume the bot' }));
    await waitFor(() => expect(within(pause).getByRole('button', { name: 'Pause the bot' })).toBeTruthy());
    expect(actions).toEqual(['pause', 'resume']);
  });

  it('explains a pause for inactivity', async () => {
    mockSession();
    mockStatus({ running: false, online: false, paused: 'inactive' });
    renderApp('/channels/00000000-0000-4000-8000-000000000001/bot');
    const pause = await screen.findByRole('region', { name: 'Pause the bot' });
    expect(await within(pause).findByText(/comes back on its own when you go live/)).toBeTruthy();
    expect(within(pause).getByRole('button', { name: 'Resume the bot' })).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Bot account' })).getByText('Paused for inactivity')).toBeTruthy();
  });

  it('disconnects the account from the menu after asking, and goes back to the login', async () => {
    mockSession();
    mockStatus();
    let disconnected = false;
    network.use(http.post('/api/session/disconnect', () => {
      disconnected = true;
      return new HttpResponse(null, { status: 204 });
    }));
    renderApp('/channels/00000000-0000-4000-8000-000000000001/bot');
    await screen.findByRole('region', { name: 'Bot account' });
    // It is an account action, so it lives in the menu, under the account, not on a channel's page.
    expect(screen.queryByRole('region', { name: 'Disconnect your account' })).toBeNull();
    await userEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: /^Account menu of / }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Disconnect account…' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Disconnect your account?' });
    expect(within(dialog).getByText('RungeBot\'s access to Twitch is revoked')).toBeTruthy();
    expect(within(dialog).getByText('Commands, reactions, events, and timers')).toBeTruthy();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(disconnected).toBe(true));
    expect(await screen.findByRole('link', { name: /Log in with Twitch/ })).toBeTruthy();
  });

  it('keeps the confirmation open with the error when the disconnection fails', async () => {
    mockSession();
    mockStatus();
    network.use(http.post('/api/session/disconnect', () => HttpResponse.json({ message: 'Twitch did not answer.' }, { status: 502 })));
    renderApp('/channels/00000000-0000-4000-8000-000000000001/bot');
    await screen.findByRole('region', { name: 'Bot account' });
    await userEvent.click(within(screen.getByRole('navigation')).getByRole('button', { name: /^Account menu of / }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Disconnect account…' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Disconnect your account?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Disconnect' }));
    expect(await within(dialog).findByText(/Twitch did not answer/)).toBeTruthy();
  });
});
