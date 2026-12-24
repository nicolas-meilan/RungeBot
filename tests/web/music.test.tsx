import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import type { MusicState } from '@runge-bot/contracts/music';
import { coveredAlerts, toLimits, toLimitsForm } from '../../apps/web/src/content/music/music';
import { chooseOption, findToast, mockSession, mockStatus, network, renderApp } from './helpers';

const CHANNEL = '00000000-0000-4000-8000-000000000001';
const FRIEND = '00000000-0000-4000-8000-000000000007';
const GUIDE_DONE = `runge_bot_manual_music_created:${CHANNEL}`;

const song = (id: number, requestedBy: string | null = 'ana') => ({ id, provider: 'youtube' as const, trackId: `aaaaaaaaaa${id}`, title: `Song ${id}`, artist: 'Artist', requestedBy });

const musicState = (changes: Omit<Partial<MusicState>, 'settings'> & { settings?: Partial<MusicState['settings']> } = {}): MusicState => ({
  commands: [{ name: 'request', enabled: true, allowedRoles: ['BASIC'] }, { name: 'skip', enabled: true, allowedRoles: ['MOD'] }],
  shortcuts: [{ name: 'sr', enabled: true, taken: false }, { name: 'currentsong', enabled: true, taken: false }],
  nameTaken: false,
  providers: [{ id: 'youtube', hasKey: false }],
  queue: [],
  playerConnected: true,
  overlayConnected: true,
  ...changes,
  settings: {
    enabled: true, videoVisible: true, separateSource: false, layout: { x: 1400, y: 770, width: 480, height: 270 }, volume: 50, paused: false, queueLimit: 20, userLimit: 3,
    exemptRole: null, maxDurationSeconds: null, playlistEnabled: true, playlistOnly: false, ...changes.settings,
  },
});

/** The API of the music with this state; records what the panel writes. */
const mockMusic = (state: MusicState, { canvas = { width: 1920, height: 1080 }, fail }: { canvas?: { width: number; height: number }; fail?: string } = {}) => {
  const writes: { method: string; path: string; body: unknown }[] = [];
  network.use(
    http.get('/api/channels/:id/music', () => HttpResponse.json(state)),
    http.get('/api/channels/:id/music/playlist', () => HttpResponse.json([{ ...song(8), requestedBy: undefined }])),
    http.get('/api/channels/:id/overlay', () => HttpResponse.json({ url: 'http://localhost:6789/overlay/token' })),
    http.get('/api/channels/:id/overlay/connections', () => HttpResponse.json({ alerts: state.overlayConnected, music: state.settings.separateSource ? state.playerConnected : null })),
    http.get('/api/channels/:id/overlay/settings', () => HttpResponse.json(canvas)),
    http.get('/api/channels/:id/overlay/catalog', () => HttpResponse.json([])),
    http.get('/api/channels/:id/overlay/assets', () => HttpResponse.json([])),
    http.all('/api/channels/:id/music/*', async ({ request }) => {
      if (request.method === 'GET') return undefined;
      const text = await request.text();
      writes.push({ method: request.method, path: new URL(request.url).pathname.split('/music/')[1]!, body: text ? JSON.parse(text) : undefined });
      return fail ? HttpResponse.json({ statusCode: 400, message: fail }, { status: 400 }) : new HttpResponse(null, { status: 204 });
    }),
  );
  return writes;
};

const card = (name: string) => screen.findByRole('region', { name });
const openSettings = () => userEvent.click(screen.getByRole('tab', { name: 'Settings' }));
const openPage = async (channel = CHANNEL) => {
  const app = renderApp(`/channels/${channel}/music`);
  await screen.findByRole('heading', { level: 1, name: 'Music' });
  await card('Now playing');
  return app;
};

beforeEach(() => {
  localStorage.setItem(GUIDE_DONE, '1');
  mockSession();
  mockStatus();
});

describe('the music page', () => {
  it('turns the music on', async () => {
    const writes = mockMusic(musicState({ settings: { enabled: false } }));
    await openPage();
    expect(screen.getByText('The music is off.')).toBeTruthy();
    expect(screen.getByText(/Songs can have copyright/)).toBeTruthy();
    await userEvent.click(screen.getByRole('switch', { name: /Turn the music on/ }));
    await findToast('Music on.');
    expect(writes).toEqual([{ method: 'PUT', path: 'settings', body: { enabled: true } }]);
  });

  it('gives the music its own source, with its URL, and says when it is missing', async () => {
    const writes = mockMusic(musicState());
    const page = await openPage();
    await userEvent.click(screen.getByRole('button', { name: 'Browser source' }));
    expect(screen.queryByLabelText('Music URL')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await openSettings();
    await userEvent.click(screen.getByRole('switch', { name: /its own source/ }));
    await findToast('The music now plays in its own source.');
    expect(writes).toEqual([{ method: 'PUT', path: 'settings', body: { separateSource: true } }]);
    page.unmount();

    mockMusic(musicState({ settings: { separateSource: true }, playerConnected: false }));
    const missing = await openPage();
    expect(screen.getByText(/Your overlay is connected, but the music source is not/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Browser source' }));
    const dialog = within(await screen.findByRole('dialog'));
    expect((await dialog.findByLabelText<HTMLInputElement>('Music URL')).value).toBe('http://localhost:6789/overlay/token?source=music');
    expect(dialog.getByLabelText<HTMLInputElement>('Overlay URL').value).toBe('http://localhost:6789/overlay/token');
    expect(dialog.getAllByRole('status').map(({ textContent }) => textContent)).toEqual(['Connected', 'Not connected. Without this source, the music does not play.']);
    await userEvent.click(dialog.getByRole('button', { name: 'Regenerate the overlay URL' }));
    expect(await screen.findByText(/The one of the music changes too/)).toBeTruthy();
    missing.unmount();

    mockMusic(musicState({ settings: { separateSource: true }, playerConnected: false, overlayConnected: false }));
    await openPage();
    expect(screen.getByText(/The music source is not connected\. Open your streaming program/)).toBeTruthy();
  });

  it('opens its guide again with the help button, only for the broadcaster', async () => {
    mockMusic(musicState());
    const page = await openPage();
    await userEvent.click(screen.getByRole('button', { name: 'Need a hand?' }));
    expect(await screen.findByText('STEP BY STEP · 1 OF 6')).toBeTruthy();
    page.unmount();
    await openPage(FRIEND);
    expect(screen.queryByRole('button', { name: 'Need a hand?' })).toBeNull();
  });

  it('says which command to rename when one is called !songs, and leads to it', async () => {
    mockMusic(musicState({ settings: { enabled: false }, nameTaken: true }));
    await openPage();
    expect(screen.getByRole('switch', { name: /Turn the music on/ }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('The music cannot be turned on')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to my command !songs' }).getAttribute('href')).toBe(`/channels/${CHANNEL}/commands/songs`);
  });

  it('only blocks the shortcut whose name is taken', async () => {
    mockMusic(musicState({ shortcuts: [{ name: 'sr', enabled: false, taken: true }, { name: 'currentsong', enabled: true, taken: false }] }));
    await openPage();
    await openSettings();
    const commands = within(await card('Commands'));
    expect(commands.getByText('!sr cannot be turned on')).toBeTruthy();
    expect(commands.getByRole('switch', { name: /!sr/ }).hasAttribute('disabled')).toBe(true);
    expect(commands.getByRole('switch', { name: /!currentsong/ }).hasAttribute('disabled')).toBe(false);
  });

  it('controls the player and the queue', async () => {
    const writes = mockMusic(musicState({ queue: [song(1, null), song(2), song(3)] }));
    await openPage();
    const player = within(await card('Now playing'));
    expect(player.getByRole('link', { name: 'Song 1' }).getAttribute('href')).toBe('https://youtu.be/aaaaaaaaaa1');
    expect(player.getByText('Artist · from the playlist')).toBeTruthy();
    await userEvent.click(player.getByRole('button', { name: 'Skip' }));
    await findToast('Song skipped.');
    await userEvent.click(player.getByRole('button', { name: 'Pause' }));
    await findToast('Music paused.');
    const queue = within(await card('Queue'));
    expect(queue.queryByRole('button', { name: 'Play Song 2 next' })).toBeNull();
    await userEvent.click(queue.getByRole('button', { name: 'Play Song 3 next' }));
    await findToast('It plays next.');
    await userEvent.type(queue.getByLabelText('Add a song to the queue', { selector: 'input' }), 'https://youtu.be/dQw4w9WgXcQ');
    await userEvent.click(queue.getByRole('button', { name: 'Add' }));
    await findToast('Song added to the queue.');
    expect(writes).toEqual([
      { method: 'POST', path: 'player', body: { action: 'skip' } },
      { method: 'POST', path: 'player', body: { action: 'pause' } },
      { method: 'POST', path: 'queue/3/promote', body: undefined },
      { method: 'POST', path: 'queue', body: { song: 'https://youtu.be/dQw4w9WgXcQ' } },
    ]);
  });

  it('keeps what was written when the server refuses it, and says why', async () => {
    mockMusic(musicState(), { fail: 'That video does not exist.' });
    await openPage();
    const input = within(await card('Queue')).getByLabelText<HTMLInputElement>('Add a song to the queue', { selector: 'input' });
    await userEvent.type(input, 'https://youtu.be/dQw4w9WgXcQ{Enter}');
    await findToast('That video does not exist.');
    expect(input.value).toBe('https://youtu.be/dQw4w9WgXcQ');
  });

  it('says when no overlay is connected', async () => {
    mockMusic(musicState({ playerConnected: false }));
    await openPage();
    expect(screen.getByText(/The overlay is not connected\. Open your streaming program/)).toBeTruthy();
  });

  it('opens the same OBS source as the overlay', async () => {
    mockMusic(musicState());
    await openPage();
    await userEvent.click(screen.getByRole('button', { name: 'Browser source' }));
    expect(await screen.findByTestId('overlay-browser-source')).toBeTruthy();
  });

  it('saves the limits', async () => {
    const writes = mockMusic(musicState());
    await openPage();
    await openSettings();
    const limits = within(await card('Limits'));
    const user = limits.getByLabelText('Songs per person in the queue');
    await userEvent.clear(user);
    await userEvent.type(user, '1');
    await userEvent.type(limits.getByLabelText('Longest song (minutes)'), '7.5');
    await chooseOption('No limit per person for', 'VIPs');
    await userEvent.click(limits.getByRole('button', { name: 'Save' }));
    await findToast('Saved.');
    expect(writes).toEqual([{ method: 'PUT', path: 'settings', body: { queueLimit: 20, userLimit: 1, exemptRole: 'VIP', maxDurationSeconds: 450 } }]);
  });

  it('explains that the key is optional and only for searching, and saves it', async () => {
    const writes = mockMusic(musicState());
    await openPage();
    await openSettings();
    const search = within(await card('Search by name (optional)'));
    expect(search.getByText('This is optional. Without a key, everything works with YouTube links.')).toBeTruthy();
    expect(search.getByText('!sr never gonna give you up')).toBeTruthy();
    await userEvent.type(search.getByLabelText('YouTube key'), 'my-key');
    await userEvent.click(search.getByRole('button', { name: 'Save' }));
    await findToast('Key saved.');
    expect(writes).toEqual([{ method: 'PUT', path: 'providers/youtube/key', body: { key: 'my-key' } }]);
    expect(search.getByLabelText<HTMLInputElement>('YouTube key').value).toBe('');
  });

  it('hides the video, and shows its box inside a canvas that became smaller', async () => {
    const writes = mockMusic(musicState(), { canvas: { width: 640, height: 360 } });
    await openPage();
    await openSettings();
    const video = within(await card('Video on screen'));
    const x = await video.findByLabelText<HTMLInputElement>(/^Music video X/);
    expect(x.value).toBe('160');
    expect(video.getByText('We recommend leaving it visible.')).toBeTruthy();
    await userEvent.click(video.getByRole('switch', { name: /Show the video/ }));
    await waitFor(() => expect(writes).toEqual([{ method: 'PUT', path: 'settings', body: { videoVisible: false } }]));
  });

  it('keeps what is not saved when looking at the other tab', async () => {
    mockMusic(musicState());
    await openPage();
    await openSettings();
    await userEvent.type(screen.getByLabelText('YouTube key'), 'my-key');
    await userEvent.click(screen.getByRole('tab', { name: 'Live' }));
    expect(await card('Now playing')).toBeTruthy();
    await openSettings();
    expect(screen.getByLabelText<HTMLInputElement>('YouTube key').value).toBe('my-key');
  });

  it('gives moderators only the player, the queue, and the playlist', async () => {
    mockMusic(musicState());
    await openPage(FRIEND);
    expect(await card('Queue')).toBeTruthy();
    expect(await card('Playlist')).toBeTruthy();
    for (const name of ['Commands', 'Limits', 'Video on screen', 'Search by name (optional)']) expect(screen.queryByRole('region', { name })).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
  });
});

describe('the guide of the music', () => {
  it('starts by itself the first time, and goes through every step', async () => {
    localStorage.removeItem(GUIDE_DONE);
    mockMusic(musicState({ settings: { enabled: false } }));
    await openPage();
    const guide = within(await screen.findByRole('dialog'));
    for (let step = 1; step < 6; step += 1) {
      expect(guide.getByText(`FIRST TIME · ${step} OF 6`)).toBeTruthy();
      // The page opens the part that has what the step points at.
      expect(screen.getByRole('tab', { name: step < 4 ? 'Live' : 'Settings' }).getAttribute('aria-selected')).toBe('true');
      await userEvent.click(guide.getByRole('button', { name: 'Next' }));
    }
    expect(guide.getByText(/optional/i)).toBeTruthy();
    await userEvent.click(guide.getByRole('button', { name: 'Finish guide' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem(GUIDE_DONE)).toBe('1');
  });
});

describe('the numbers of the music page', () => {
  it('writes the longest song in minutes', () => {
    const { settings } = musicState({ settings: { maxDurationSeconds: 90 } });
    expect(toLimitsForm(settings).maxMinutes).toBe('1.5');
    expect(toLimits({ ...toLimitsForm(settings), maxMinutes: '' }).maxDurationSeconds).toBeNull();
  });

  it('names each alert the video covers once', () => {
    const box = (key: string, name: string, x: number) => ({ key, name, layout: { x, y: 0, width: 100, height: 100 } });
    expect(coveredAlerts({ x: 50, y: 50, width: 200, height: 200 }, [box('a', 'Follow', 0), box('b', 'Follow', 100), box('c', 'Raid', 250)])).toEqual(['Follow']);
  });
});
