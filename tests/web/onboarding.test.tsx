import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { Session } from '@runge-bot/contracts/session';
import { mockSession, mockStatus, renderApp, SESSION } from './helpers';

const loginParams = (link: HTMLElement) => {
  const url = new URL(link.getAttribute('href')!, 'http://localhost');
  expect(url.pathname).toBe('/auth/twitch/login');
  return Object.fromEntries(url.searchParams);
};

const NEW_CHANNEL = { id: '00000000-0000-4000-8000-000000000001', name: 'streamer', access: 'broadcaster', bot: null, broadcasterConnected: true, ready: false } as const;
const MOD_CHANNEL = SESSION.channels[1]!;
const withChannels = (...channels: Session['channels']): Session => ({ ...SESSION, channels });

describe('onboarding', () => {
  it('sends a session without channels to connect one, logging in its own account as the broadcaster', async () => {
    mockSession(withChannels());
    const { history } = renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Add your channel' })).toBeTruthy();
    expect(history.location.pathname).toBe('/setup');
    expect(screen.getByRole('heading', { name: 'Connect your channel' })).toBeTruthy();
    expect(loginParams(screen.getByRole('link', { name: 'Connect with Twitch' })))
      .toEqual({ role: 'broadcaster', username: 'streamer', returnTo: '/setup' });
    expect(screen.queryByLabelText('Channel')).toBeNull();
  });

  it('shows why the last login failed', async () => {
    mockSession(withChannels());
    renderApp('/setup?loginError=Twitch+authorized+%22otro%22%2C+not+%22streamer%22.');
    expect((await screen.findByRole('alert')).textContent).toBe('Twitch authorized "otro", not "streamer".');
  });

  it('only asks for the bot\'s Twitch login once the panel login connected the channel: another account or the own one', async () => {
    mockSession(withChannels(NEW_CHANNEL));
    mockStatus({ running: false, online: false, paused: null });
    renderApp('/setup');
    expect(await screen.findByRole('heading', { name: 'Choose the bot' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Connect with Twitch' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Log in the bot with Twitch' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Log in the bot with Twitch' }).hasAttribute('disabled')).toBe(true);

    const login = screen.getByLabelText('Bot\'s Twitch login');
    await userEvent.type(login, ' @MyBot ');
    expect(screen.getByText(/Twitch will ask you to log in as mybot/)).toBeTruthy();
    expect(loginParams(screen.getByRole('link', { name: 'Log in the bot with Twitch' })))
      .toEqual({ role: 'bot', username: 'mybot', channel: 'streamer', returnTo: '/setup' });

    await userEvent.clear(login);
    await userEvent.type(login, 'Streamer');
    expect(screen.getByText(/Your own account will be the bot/)).toBeTruthy();
    expect(loginParams(screen.getByRole('link', { name: 'Log in the bot with Twitch' })))
      .toEqual({ role: 'bot', username: 'streamer', channel: 'streamer', returnTo: '/setup' });
  });

  it('goes back to the broadcaster login when the channel lost its tokens, even with a bot that logged in', async () => {
    mockSession(withChannels({ ...NEW_CHANNEL, bot: 'botty', broadcasterConnected: false }));
    renderApp('/setup');
    expect(await screen.findByRole('heading', { name: 'Connect your channel' })).toBeTruthy();
    expect(loginParams(screen.getByRole('link', { name: 'Connect with Twitch' })))
      .toEqual({ role: 'broadcaster', username: 'streamer', returnTo: '/setup' });
    expect(screen.queryByLabelText('Bot\'s Twitch login')).toBeNull();
  });

  it('opens the channel once it is ready', async () => {
    mockSession();
    mockStatus();
    const { history } = renderApp('/setup');
    expect(await screen.findByRole('heading', { level: 1, name: 'streamer' })).toBeTruthy();
    expect(history.location.pathname).toBe('/channels/00000000-0000-4000-8000-000000000001');
    expect(screen.queryByRole('link', { name: 'Add your channel' })).toBeNull();
  });

  it('asks the broadcaster to finish the setup of a channel whose bot cannot run it', async () => {
    mockSession(withChannels({ ...NEW_CHANNEL, bot: 'botty' }));
    mockStatus({ running: false, online: false, paused: null });
    renderApp('/channels/00000000-0000-4000-8000-000000000001?loginError=The+login+of+botty+did+not+grant%3A+chat%3Aread.');
    const card = await screen.findByRole('region', { name: 'Finish setup' });
    expect(within(card).getByRole('alert').textContent).toBe('Some Twitch permissions are missing. Try again and accept all of them.');
    expect(within(card).getByText(/The bot of this channel is botty/)).toBeTruthy();
    expect((within(card).getByLabelText('Bot\'s Twitch login') as HTMLInputElement).value).toBe('botty');
    expect(loginParams(within(card).getByRole('link', { name: 'Log in the bot with Twitch' })))
      .toEqual({ role: 'bot', username: 'botty', channel: 'streamer', returnTo: '/channels/00000000-0000-4000-8000-000000000001' });
  });

  it('asks the broadcaster to connect the channel before the bot when its tokens are missing', async () => {
    mockSession(withChannels({ ...NEW_CHANNEL, bot: 'botty', broadcasterConnected: false }));
    mockStatus({ running: false, online: false, paused: null });
    renderApp('/channels/00000000-0000-4000-8000-000000000001');
    const card = await screen.findByRole('region', { name: 'Finish setup' });
    expect(within(card).getByText(/Your channel is not connected: log in to Twitch as streamer/)).toBeTruthy();
    expect(loginParams(within(card).getByRole('link', { name: 'Connect with Twitch' })))
      .toEqual({ role: 'broadcaster', username: 'streamer', returnTo: '/channels/00000000-0000-4000-8000-000000000001' });
    expect(within(card).queryByLabelText('Bot\'s Twitch login')).toBeNull();
  });

  it('does not ask moderators to finish the setup', async () => {
    mockSession(withChannels(NEW_CHANNEL, { ...MOD_CHANNEL, ready: false }));
    mockStatus({ running: false, online: false, paused: null });
    renderApp('/channels/00000000-0000-4000-8000-000000000007');
    expect(await screen.findByRole('heading', { level: 1, name: 'friend' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Finish setup' })).toBeNull();
  });

  it('lets someone who only moderates channels add their own', async () => {
    mockSession(withChannels(MOD_CHANNEL));
    mockStatus();
    renderApp('/channels/00000000-0000-4000-8000-000000000007');
    await userEvent.click(await screen.findByRole('link', { name: 'Add your channel' }));
    expect(await screen.findByRole('heading', { name: 'Add your channel' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Add your channel' }).getAttribute('aria-current')).toBe('page');
  });
});
