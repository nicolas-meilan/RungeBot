import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Session } from '@runge-bot/contracts/session';
import { mockSession, mockStatus, renderApp, SESSION } from './helpers';

const loginParams = (link: HTMLElement) => Object.fromEntries(new URL(link.getAttribute('href')!, 'http://localhost').searchParams);
const withOwnChannel = (changes: Partial<Session['channels'][number]>): Session => ({
  ...SESSION,
  channels: [{ ...SESSION.channels[0]!, ...changes }, SESSION.channels[1]!],
});

describe('bot page', () => {
  it('shows the bot of the channel and changes it with a Twitch login that comes back here', async () => {
    mockSession();
    mockStatus({ running: true, online: false });
    renderApp('/channels/00000000-0000-4000-8000-000000000001/bot');
    const account = await screen.findByRole('region', { name: 'Bot account' });
    expect(within(account).getByText('botty')).toBeTruthy();
    expect(within(account).getByText('A separate account')).toBeTruthy();
    expect(within(account).getByText('Logged in')).toBeTruthy();
    expect(await within(account).findByText('Bot running')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Bot' }).getAttribute('aria-current')).toBe('page');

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
    mockStatus({ running: false, online: false });
    renderApp('/channels/00000000-0000-4000-8000-000000000001/bot?loginError=The+login+of+streamer+did+not+grant%3A+chat%3Aread.');
    const account = await screen.findByRole('region', { name: 'Bot account' });
    expect(within(account).getByText('Your own account')).toBeTruthy();
    expect(within(account).getByText('Has to log in again')).toBeTruthy();
    const change = screen.getByRole('region', { name: 'Change the bot' });
    expect(within(change).getByRole('alert').textContent).toBe('The login of streamer did not grant: chat:read.');
    expect(within(change).getByText(/Your own account will be the bot/)).toBeTruthy();
  });

  it('says the bot waits for the channel when the broadcaster is not connected', async () => {
    mockSession(withOwnChannel({ broadcasterConnected: false, ready: false }));
    mockStatus({ running: false, online: false });
    renderApp('/channels/00000000-0000-4000-8000-000000000001/bot');
    const account = await screen.findByRole('region', { name: 'Bot account' });
    expect(within(account).getByText('Waiting for your channel to connect')).toBeTruthy();
    expect(screen.queryByText(/has to log in again before it can run the channel/)).toBeNull();
  });

  it('asks a channel without a bot to choose one', async () => {
    mockSession(withOwnChannel({ bot: null, ready: false }));
    mockStatus({ running: false, online: false });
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
});
