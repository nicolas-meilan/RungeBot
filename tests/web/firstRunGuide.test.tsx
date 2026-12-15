import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { mockSession, mockStatus, network, renderApp, SESSION } from './helpers';

const CHANNEL_ID = SESSION.channels[0]!.id;
const NEW_CHANNEL = { ...SESSION.channels[0]!, bot: null, broadcasterConnected: true, ready: false };

const emptyStarterResources = (channelId = CHANNEL_ID) => network.use(
  http.get(`/api/channels/${channelId}/commands`, () => HttpResponse.json([])),
  http.get(`/api/channels/${channelId}/events`, () => HttpResponse.json([])),
  http.get(`/api/channels/${channelId}/timers`, () => HttpResponse.json([])),
  http.get(`/api/channels/${channelId}/lists`, () => HttpResponse.json([])),
);

describe('first-run guide', () => {
  it('waits for the preset decision, then guides through language, channel, and bot login', async () => {
    const secondChannel = { ...NEW_CHANNEL, id: '00000000-0000-4000-8000-000000000002', name: 'secondstreamer' };
    mockSession({ ...SESSION, channels: [NEW_CHANNEL, secondChannel, SESSION.channels[1]!] });
    mockStatus({ running: false, online: false, paused: null });
    emptyStarterResources();
    renderApp(`/channels/${CHANNEL_ID}`);

    const preset = await screen.findByRole('dialog', { name: 'Your channel is ready for its first setup' });
    expect(screen.queryByRole('dialog', { name: 'Choose your language' })).toBeNull();
    await userEvent.click(within(preset).getByRole('button', { name: 'No, maybe later' }));

    const guide = await screen.findByRole('dialog', { name: 'Choose your language' });
    expect(within(guide).getByText('Step 1 of 3')).toBeTruthy();
    expect(within(guide).getByRole('combobox', { name: 'Language' })).toBeTruthy();
    await userEvent.click(within(guide).getByRole('button', { name: 'Continue' }));

    expect(within(guide).getByRole('heading', { name: 'Choose a channel' })).toBeTruthy();
    const channelPicker = within(guide).getByRole('combobox', { name: 'Channel to set up' });
    await userEvent.click(channelPicker);
    await userEvent.click(await screen.findByRole('option', { name: '#secondstreamer' }));
    await userEvent.click(within(guide).getByRole('button', { name: 'Continue' }));

    expect(within(guide).getByRole('heading', { name: 'Set up the bot account' })).toBeTruthy();
    expect(within(guide).getByText(/recommend creating a separate Twitch account/i)).toBeTruthy();
    await userEvent.type(within(guide).getByLabelText("Bot's Twitch login"), 'mybot');
    const loginLink = within(guide).getByRole('link', { name: 'Log in the bot with Twitch' });
    const loginUrl = new URL(loginLink.getAttribute('href')!, 'http://localhost');
    expect(Object.fromEntries(loginUrl.searchParams)).toEqual({
      role: 'bot', username: 'mybot', channel: 'secondstreamer', returnTo: `/channels/${secondChannel.id}`,
    });
  });

  it('lets the user skip and remembers that choice for the channel', async () => {
    mockSession({ ...SESSION, channels: [NEW_CHANNEL] });
    mockStatus({ running: false, online: false, paused: null });
    emptyStarterResources();
    renderApp(`/channels/${CHANNEL_ID}`);
    const preset = await screen.findByRole('dialog', { name: 'Your channel is ready for its first setup' });
    await userEvent.click(within(preset).getByRole('button', { name: 'No, maybe later' }));
    const guide = await screen.findByRole('dialog', { name: 'Choose your language' });
    await userEvent.click(within(guide).getByRole('button', { name: 'Skip tutorial' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(localStorage.getItem(`runge_bot_first_run_guide_skipped:${CHANNEL_ID}`)).toBe('1');
  });

  it('returns to the bot step and shows a Twitch login error after the redirect', async () => {
    mockSession({ ...SESSION, channels: [NEW_CHANNEL] });
    mockStatus({ running: false, online: false, paused: null });
    emptyStarterResources();
    localStorage.setItem(`runge_bot_starter_pack_prompted:${CHANNEL_ID}`, '1');
    sessionStorage.setItem(`runge_bot_first_run_guide_step:${CHANNEL_ID}`, '2');
    renderApp(`/channels/${CHANNEL_ID}?loginError=${encodeURIComponent('Twitch authorized the wrong account.')}`);

    const guide = await screen.findByRole('dialog', { name: 'Set up the bot account' });
    expect(within(guide).getByRole('alert').textContent).toBe('Twitch authorized the wrong account.');
    expect(within(guide).getByLabelText("Bot's Twitch login")).toBeTruthy();
  });

  it('does not show the bot setup guide when the channel already has a bot', async () => {
    const configured = { ...NEW_CHANNEL, bot: 'botty' };
    mockSession({ ...SESSION, channels: [configured] });
    mockStatus({ running: false, online: false, paused: null });
    emptyStarterResources();
    renderApp(`/channels/${CHANNEL_ID}`);
    const preset = await screen.findByRole('dialog', { name: 'Your channel is ready for its first setup' });
    await userEvent.click(within(preset).getByRole('button', { name: 'No, maybe later' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText(/recommend creating a separate Twitch account/i)).toBeNull();
  });
});
