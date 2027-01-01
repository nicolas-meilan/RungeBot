import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MusicState } from '@runge-bot/contracts/music';
import type { OverlayCatalogItem } from '@runge-bot/contracts/overlay';
import { alertBoxes, coveredAlerts, minutesToSeconds, secondsToMinutes } from '../../apps/web/src/content/music/music';
import { spotifyPlaylist } from '../../apps/web/src/content/music/spotifyPlaylist';
import { youtubePlaylist } from '../../apps/web/src/content/music/youtubePlaylist';
import { findToast, mockPanelEvents, mockSession, mockStatus, network, renderApp } from './helpers';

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
  hasPrevious: false,
  playerConnected: true,
  overlayConnected: true,
  listening: false,
  ...changes,
  settings: {
    enabled: true, videoVisible: true, separateSource: false, layout: { x: 1400, y: 770, width: 480, height: 270 }, volume: 50, paused: false, queueLimit: 20, userLimit: 3,
    exemptRoles: ['MOD'], maxDurationSeconds: null, playlistEnabled: true, playlistOnly: false, cooldownSeconds: 1, ...changes.settings,
  },
});

/** The API of the music with this state; records what the panel writes. */
const mockMusic = (state: MusicState, { canvas = { width: 1920, height: 1080 }, fail, playlist = [{ ...song(8), requestedBy: undefined }] }: {
  canvas?: { width: number; height: number }; fail?: string; playlist?: object[];
} = {}) => {
  const writes: { method: string; path: string; body: unknown }[] = [];
  network.use(
    http.get('/api/channels/:id/music', () => HttpResponse.json(state)),
    http.get('/api/channels/:id/music/playlist', () => HttpResponse.json(playlist)),
    http.get('/api/channels/:id/overlay', () => HttpResponse.json({ url: 'http://localhost:6789/overlay/token' })),
    http.get('/api/channels/:id/overlay/connections', () => HttpResponse.json({ alerts: state.overlayConnected, music: state.settings.separateSource ? state.playerConnected : null, used: false })),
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

/** A toast while the settings are open: they are modal, so its region is out of reach. */
const findToastBehind = (text: string) => screen.findAllByText(text);

const toasts = () => within(screen.getByRole('region', { name: 'Notifications' })).queryAllByRole('listitem');

const card = (name: string) => screen.findByRole('region', { name });
/** Opens the settings, and what few channels need in them. */
const openSettings = async ({ more = false } = {}) => {
  await userEvent.click(screen.getByRole('button', { name: 'Settings' }));
  const settings = within(await screen.findByRole('dialog', { name: 'Settings' }));
  if (more) await userEvent.click(settings.getByRole('button', { name: 'More options' }));
  return settings;
};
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
    expect(screen.getByText('The music is off')).toBeTruthy();
    expect(screen.getByText(/Songs can have copyright/)).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'On' }));
    await waitFor(() => expect(writes).toEqual([{ method: 'PUT', path: 'settings', body: { enabled: true } }]));
  });

  it('gives the music its own source, with its URL, and says when it is missing', async () => {
    const writes = mockMusic(musicState());
    const page = await openPage();
    await userEvent.click(screen.getByRole('button', { name: 'Browser source' }));
    expect(screen.queryByLabelText('Music URL')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    await userEvent.click((await openSettings({ more: true })).getByRole('switch', { name: /its own source/ }));
    await findToastBehind('The music now plays in its own source.');
    expect(writes).toEqual([{ method: 'PUT', path: 'settings', body: { separateSource: true } }]);
    page.unmount();

    mockMusic(musicState({ settings: { separateSource: true }, playerConnected: false }));
    const missing = await openPage();
    expect(screen.getByText(/Your overlay is connected, but the music has its own source/)).toBeTruthy();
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
    expect(screen.getByText('Music source not connected')).toBeTruthy();
    expect(screen.getByText(/^Open your streaming program/)).toBeTruthy();
  });

  it('opens its guide again with the help button, only for the broadcaster', async () => {
    mockMusic(musicState());
    const page = await openPage();
    await userEvent.click(screen.getByRole('button', { name: 'Need a hand?' }));
    expect(await screen.findByText('STEP BY STEP · 1 OF 5')).toBeTruthy();
    page.unmount();
    await openPage(FRIEND);
    expect(screen.queryByRole('button', { name: 'Need a hand?' })).toBeNull();
  });

  it('says which command to rename when one is called !songs, and leads to it', async () => {
    mockMusic(musicState({ settings: { enabled: false }, nameTaken: true }));
    await openPage();
    expect(screen.getByRole('button', { name: 'On' }).hasAttribute('disabled')).toBe(true);
    expect(screen.getByText('The music cannot be turned on')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to my command !songs' }).getAttribute('href')).toBe(`/channels/${CHANNEL}/commands/songs`);
  });

  it('only blocks the shortcut whose name is taken', async () => {
    const writes = mockMusic(musicState({
      commands: ['request', 'current'].map((name) => ({ name, enabled: true, allowedRoles: ['BASIC'] })),
      shortcuts: [{ name: 'sr', enabled: false, taken: true }, { name: 'currentsong', enabled: true, taken: false }],
    }));
    await openPage();
    const settings = await openSettings();
    expect(settings.getByText('!sr cannot be turned on')).toBeTruthy();
    expect(settings.getByRole('link', { name: 'Go to my command !sr' })).toBeTruthy();
    expect(settings.getByRole('switch', { name: '!sr' }).hasAttribute('disabled')).toBe(true);
    expect(settings.getByText('Shortcut of !songs request. The same roles use it.')).toBeTruthy();
    const shortcut = settings.getByRole('switch', { name: '!currentsong' });
    expect(shortcut.getAttribute('aria-checked')).toBe('true');
    await userEvent.click(shortcut);
    await waitFor(() => expect(writes).toEqual([{ method: 'PUT', path: 'shortcuts/currentsong', body: { enabled: false } }]));
  });

  it('chooses who uses each command with the roles of the commands, saved one after the other', async () => {
    const writes = mockMusic(musicState({ commands: [{ name: 'request', enabled: true, allowedRoles: ['BASIC'] }, { name: 'skip', enabled: true, allowedRoles: ['MOD', 'VIP'] }] }));
    await openPage();
    const settings = await openSettings();
    // Always in view, those of every command.
    const request = within(settings.getByRole('group', { name: 'Who can use !songs request' }));
    expect(request.getByRole('checkbox', { name: 'Everyone', checked: true })).toBeTruthy();
    // Small screens only have an arrow, which opens them.
    const short = settings.getByRole('button', { name: 'Who can use !songs skip: VIPs · Moderators' });
    await userEvent.click(short);
    expect(short.getAttribute('aria-expanded')).toBe('true');
    const roles = within(settings.getByRole('group', { name: 'Who can use !songs skip' }));
    await userEvent.click(roles.getByRole('checkbox', { name: 'Subscribers' }));
    await userEvent.click(roles.getByRole('checkbox', { name: 'VIPs' }));
    await waitFor(() => expect(writes).toEqual([
      { method: 'PUT', path: 'commands/skip', body: { enabled: true, allowedRoles: ['MOD', 'VIP', 'SUBSCRIPTOR'] } },
      { method: 'PUT', path: 'commands/skip', body: { enabled: true, allowedRoles: ['MOD', 'SUBSCRIPTOR'] } },
    ]));
  });

  it('says how a song gets there while there is none', async () => {
    mockMusic(musicState({ shortcuts: [{ name: 'sr', enabled: false, taken: false }] }), { playlist: [] });
    await openPage();
    expect(await screen.findByRole('heading', { name: 'Add songs' })).toBeTruthy();
    expect(screen.getByText('!songs request name of the song')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Queue' })).toBeNull();
    // Nothing plays, so there is nothing to pause or skip.
    expect(screen.queryByRole('button', { name: 'Skip' })).toBeNull();
  });

  it('controls the player and the queue', async () => {
    const writes = mockMusic(musicState({ queue: [song(1, null), song(2, null), song(3)] }));
    await openPage();
    const player = within(await card('Now playing'));
    expect(player.getByRole('link', { name: 'Song 1' }).getAttribute('href')).toBe('https://youtu.be/aaaaaaaaaa1');
    expect(player.getByText('Artist · from your playlist')).toBeTruthy();
    await userEvent.click(player.getByRole('button', { name: 'Skip' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    await userEvent.click(player.getByRole('button', { name: 'Pause' }));
    await waitFor(() => expect(writes).toHaveLength(2));
    const queue = within(await card('Queue'));
    expect(queue.getAllByText(/^Artist/).map(({ textContent }) => textContent)).toEqual(['Artist · from your playlist', 'Artist · requested by ana']);
    expect(queue.queryByRole('button', { name: 'Play Song 2 next' })).toBeNull();
    await userEvent.click(queue.getByRole('button', { name: 'Play Song 3 next' }));
    await waitFor(() => expect(writes).toHaveLength(3));
    // What the page already shows is not said again.
    expect(toasts()).toHaveLength(0);
    const input = screen.getByLabelText('Song name or link');
    await userEvent.type(input, 'https://youtu.be/dQw4w9WgXcQ');
    await userEvent.click(screen.getByRole('button', { name: 'To the queue' }));
    await findToast('Song added to the queue.');
    await userEvent.type(input, 'https://youtu.be/dQw4w9WgXcQ');
    await userEvent.click(screen.getByRole('button', { name: 'To the playlist' }));
    await findToast('Song added to your playlist.');
    expect(writes).toEqual([
      { method: 'POST', path: 'player', body: { action: 'skip' } },
      { method: 'POST', path: 'player', body: { action: 'pause' } },
      { method: 'POST', path: 'queue/3/promote', body: undefined },
      { method: 'POST', path: 'queue', body: { song: 'https://youtu.be/dQw4w9WgXcQ' } },
      { method: 'POST', path: 'playlist', body: { song: 'https://youtu.be/dQw4w9WgXcQ' } },
    ]);
  });

  it('says why something failed, also what says nothing when it goes well', async () => {
    mockMusic(musicState({ queue: [song(1)] }), { fail: 'The music is off.' });
    await openPage();
    await userEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await findToast('The music is off.');
    expect(toasts()).toHaveLength(1);
  });

  it('keeps what was written when the server refuses it, and says why', async () => {
    mockMusic(musicState(), { fail: 'That video does not exist.' });
    await openPage();
    const input = screen.getByLabelText<HTMLInputElement>('Song name or link');
    await userEvent.type(input, 'https://youtu.be/dQw4w9WgXcQ{Enter}');
    await findToast('That video does not exist.');
    expect(input.value).toBe('https://youtu.be/dQw4w9WgXcQ');
  });

  it('empties the queue and the playlist, after asking', async () => {
    const writes = mockMusic(musicState({ queue: [song(1), song(2), song(3)] }), { playlist: [song(8), song(9)] });
    await openPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Clear the queue' }));
    await userEvent.click(within(await screen.findByRole('alertdialog', { name: 'Remove the 2 songs waiting?' })).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(writes).toHaveLength(1));
    await userEvent.click(screen.getByRole('button', { name: 'Clear your playlist' }));
    await userEvent.click(within(await screen.findByRole('alertdialog', { name: 'Remove the 2 songs of your playlist?' })).getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(writes.map(({ method, path }) => `${method} ${path}`)).toEqual(['DELETE queue', 'DELETE playlist']));
  });

  it('says when no overlay is connected', async () => {
    mockMusic(musicState({ playerConnected: false }));
    await openPage();
    expect(screen.getByText('Overlay not connected')).toBeTruthy();
    expect(screen.getByText(/^Open your streaming program/)).toBeTruthy();
  });

  it('opens the same OBS source as the overlay', async () => {
    mockMusic(musicState());
    await openPage();
    await userEvent.click(screen.getByRole('button', { name: 'Browser source' }));
    expect(await screen.findByTestId('overlay-browser-source')).toBeTruthy();
  });

  it('saves each limit when it is left, also by closing the settings', async () => {
    const writes = mockMusic(musicState());
    await openPage();
    const settings = await openSettings({ more: true });
    const user = settings.getByLabelText('Songs per person');
    await userEvent.clear(user);
    await userEvent.type(user, '1{Enter}');
    await findToastBehind('Saved.');
    await userEvent.click(within(settings.getByRole('group', { name: 'No limit per person for' })).getByRole('checkbox', { name: 'VIPs' }));
    await userEvent.type(settings.getByLabelText('Longest song (minutes)'), '7.5');
    const cooldown = settings.getByLabelText('Wait between commands (seconds)');
    await userEvent.clear(cooldown);
    await userEvent.type(cooldown, '5');
    await userEvent.click(settings.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(writes).toEqual([
      { method: 'PUT', path: 'settings', body: { userLimit: 1 } },
      { method: 'PUT', path: 'settings', body: { exemptRoles: ['MOD', 'VIP'] } },
      { method: 'PUT', path: 'settings', body: { maxDurationSeconds: 450 } },
      { method: 'PUT', path: 'settings', body: { cooldownSeconds: 5 } },
    ]));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('explains that the key is not needed, and saves it', async () => {
    const writes = mockMusic(musicState());
    await openPage();
    const settings = await openSettings({ more: true });
    expect(settings.getByText(/You do not need it: your chat can already ask by name/)).toBeTruthy();
    const key = settings.getByLabelText<HTMLInputElement>('YouTube key (optional)');
    await userEvent.type(key, 'my-key{Enter}');
    await findToastBehind('Key saved.');
    expect(writes).toEqual([{ method: 'PUT', path: 'providers/youtube/key', body: { key: 'my-key' } }]);
    expect(key.value).toBe('');
  });

  it('hides the video, and saves where it goes inside a canvas that became smaller', async () => {
    const writes = mockMusic(musicState(), { canvas: { width: 640, height: 360 } });
    await openPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Exact position' }));
    const x = screen.getByLabelText<HTMLInputElement>(/^Music video X/);
    expect(x.value).toBe('160');
    await userEvent.clear(x);
    await userEvent.type(x, '20');
    await waitFor(() => expect(writes).toHaveLength(1));
    expect(toasts()).toHaveLength(0);
    await userEvent.click(screen.getByRole('switch', { name: 'Show the video' }));
    await waitFor(() => expect(writes).toEqual([
      { method: 'PUT', path: 'settings', body: { layout: { x: 20, y: 90, width: 480, height: 270 } } },
      { method: 'PUT', path: 'settings', body: { videoVisible: false } },
    ]));
  });

  it('plays a song of the playlist now, and marks the one that plays', async () => {
    const list = [8, 9].map((id) => ({ ...song(id), requestedBy: undefined }));
    const writes = mockMusic(musicState({ queue: [{ ...song(1, null), trackId: list[1]!.trackId, title: 'Song 9' }, song(2)] }), { playlist: list });
    await openPage();
    const playlist = within(await card('Playlist, if nobody asks'));
    const [other, playing] = await playlist.findAllByRole('listitem');
    expect(playing!.getAttribute('aria-current')).toBe('true');
    expect(within(playing!).getByRole('img', { name: 'Playing now' })).toBeTruthy();
    expect(within(playing!).queryByRole('button', { name: 'Play Song 9 now' })).toBeNull();
    expect(other!.hasAttribute('aria-current')).toBe(false);
    await userEvent.click(within(other!).getByRole('button', { name: 'Play Song 8 now' }));
    await waitFor(() => expect(writes).toEqual([{ method: 'POST', path: 'playlist/8/play', body: undefined }]));
  });

  it('goes back to the previous song only when there is one', async () => {
    mockMusic(musicState({ queue: [song(1)] }));
    const page = await openPage();
    expect(screen.getByRole('button', { name: 'Previous song' }).hasAttribute('disabled')).toBe(true);
    page.unmount();
    const writes = mockMusic(musicState({ hasPrevious: true }));
    await openPage();
    await userEvent.click(screen.getByRole('button', { name: 'Previous song' }));
    await waitFor(() => expect(writes).toEqual([{ method: 'POST', path: 'player', body: { action: 'previous' } }]));
  });

  it('gives moderators only the player, the queue, and the playlist', async () => {
    mockMusic(musicState());
    await openPage(FRIEND);
    expect(await card('Queue')).toBeTruthy();
    expect(await card('Playlist, if nobody asks')).toBeTruthy();
    for (const name of ['Settings', 'Browser source', 'Exact position']) expect(screen.queryByRole('button', { name })).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
  });
});

describe('the guide of the music', () => {
  it('starts by itself the first time, and goes through every step', async () => {
    localStorage.removeItem(GUIDE_DONE);
    mockMusic(musicState({ settings: { enabled: false } }));
    await openPage();
    const guide = () => within(screen.getByRole('dialog', { name: (name, element) => element.getAttribute('aria-labelledby') === 'first-create-title' }));
    await screen.findByText('FIRST TIME · 1 OF 5');
    for (let step = 1; step <= 5; step += 1) {
      expect(guide().getByText(`FIRST TIME · ${step} OF 5`)).toBeTruthy();
      // It opens what the step points at, and closes it after.
      expect(!!screen.queryByRole('dialog', { name: 'Settings' })).toBe(step === 5);
      // The key is not needed to ask by name: the guide does not talk about it.
      expect(guide().queryByText(/key/i)).toBeNull();
      if (step === 5) {
        expect(guide().getByText('!sr bohemian rhapsody')).toBeTruthy();
        // Only the guide closes it while it shows something in it.
        await userEvent.keyboard('{Escape}');
        await userEvent.click(screen.getByRole('button', { name: 'Close' }));
        expect(screen.getByRole('dialog', { name: 'Settings' })).toBeTruthy();
      }
      if (step < 5) await userEvent.click(guide().getByRole('button', { name: 'Next' }));
    }
    await userEvent.click(guide().getByRole('button', { name: 'Finish guide' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem(GUIDE_DONE)).toBe('1');
  });
});

describe('the numbers of the music page', () => {
  it('knows the link of a playlist, and the one of a video inside a playlist', () => {
    expect(youtubePlaylist('https://www.youtube.com/playlist?list=PLabc-123')).toEqual({ id: 'PLabc-123', whole: true });
    expect(youtubePlaylist(' music.youtube.com/playlist?list=PLabc&si=x ')).toEqual({ id: 'PLabc', whole: true });
    for (const text of ['https://www.youtube.com/watch?v=aaaaaaaaaa1&list=PLabc', 'https://youtu.be/aaaaaaaaaa1?list=PLabc']) {
      expect(youtubePlaylist(text)).toEqual({ id: 'PLabc', whole: false });
    }
    // The mixes of YouTube and the lists only its owner sees cannot be read.
    for (const text of ['https://www.youtube.com/watch?v=aaaaaaaaaa1&list=RDaaaaaaaaaa1', 'https://www.youtube.com/watch?v=aaaaaaaaaa1&list=WL', 'https://www.youtube.com/watch?v=aaaaaaaaaa1', 'https://evil.test/playlist?list=PLabc', 'youtube.com/playlist', 'never gonna', '']) {
      expect(youtubePlaylist(text)).toBeUndefined();
    }
  });

  it('writes the longest song in minutes', () => {
    expect([secondsToMinutes(90), secondsToMinutes(null)]).toEqual(['1.5', '']);
    expect([minutesToSeconds('1.5'), minutesToSeconds(' ')]).toEqual([90, null]);
  });

  it('names each alert the video covers once', () => {
    const box = (key: string, name: string, x: number) => ({ key, names: [name], layout: { x, y: 0, width: 100, height: 100 } });
    expect(coveredAlerts({ x: 50, y: 50, width: 200, height: 200 }, [box('a', 'Follow', 0), box('b', 'Follow', 100), box('c', 'Raid', 250)])).toEqual(['Follow']);
  });

  it('shows the alerts of the same place as one box with every name, so they can be read', () => {
    const alert = (command: string, x: number) => ({
      key: `builtin:${command}`, label: `!${command}`, trigger: { sourceType: 'builtin', command },
      configured: { enabled: true, cooldownSeconds: 0, queued: false, elements: [{ type: 'html', durationSeconds: 5, delaySeconds: 0, position: 0, config: { html: '', css: '', js: '', layout: { x, y: 0, width: 100, height: 100 } } }] },
    }) as unknown as OverlayCatalogItem;
    const boxes = alertBoxes([alert('help', 0), alert('commands', 0), alert('uptime', 300)], [], 1920, 1080);
    expect(boxes.map(({ names }) => names)).toEqual([['!help', '!commands'], ['!uptime']]);
  });
});

describe('listening in RungeBot', () => {
  const PLAYER = 'http://localhost:6789/overlay/token?source=panel&key=k1';
  const LISTENING = 'runge-bot-listening';
  /** The API of a channel that can be turned to the panel; `state` is what it says from then on. */
  const mockListen = (state: MusicState, { fail }: { fail?: string } = {}) => {
    mockMusic(state);
    const asked: boolean[] = [];
    network.use(
      http.get('/api/channels/:id/music', () => HttpResponse.json(state)),
      http.put('/api/channels/:id/music/listen', async ({ request }) => {
        const { on } = await request.json() as { on: boolean };
        asked.push(on);
        if (fail) return HttpResponse.json({ statusCode: 400, message: fail }, { status: 400 });
        state.listening = on;
        return HttpResponse.json({ url: on ? PLAYER : null });
      }),
    );
    return asked;
  };
  const player = () => screen.queryByTitle<HTMLIFrameElement>('Music player');
  const toggle = () => screen.findByRole('switch', { name: 'Listen in RungeBot' });

  afterEach(() => { sessionStorage.clear(); localStorage.removeItem('runge-bot-music-player'); });

  it('puts the video in the place of the canvas, and gives the music back when it is turned off', async () => {
    const asked = mockListen(musicState({ queue: [song(1)] }));
    await openPage();
    await screen.findByRole('switch', { name: 'Show the video' });
    // The guide is about OBS: there is nothing to ask it while the music sounds here.
    expect(screen.getByRole('button', { name: 'Need a hand?' })).toBeTruthy();
    await userEvent.click(await toggle());
    await waitFor(() => expect(player()?.src).toBe(PLAYER));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Need a hand?' })).toBeNull());
    expect(player()!.allow).toBe('autoplay *');
    expect(screen.queryByRole('switch', { name: 'Show the video' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Browser source' })).toBeNull();
    screen.getByText('Playing in RungeBot');
    // In Music it has no bar of its own.
    expect(screen.queryByRole('button', { name: 'Stop listening in RungeBot' })).toBeNull();
    await userEvent.click(await toggle());
    await waitFor(() => expect(player()).toBeNull());
    await screen.findByRole('switch', { name: 'Show the video' });
    expect(asked).toEqual([true, false]);
    expect(sessionStorage.getItem(LISTENING)).toBeNull();
  });

  it('goes on in the other sections, small, without loading again, and can be moved and closed', async () => {
    mockListen(musicState({ queue: [song(1)] }));
    network.use(http.get('/api/channels/:id/lists', () => HttpResponse.json([])));
    await openPage();
    await userEvent.click(await toggle());
    await waitFor(() => expect(player()).toBeTruthy());
    expect(screen.queryByText('It is playing in another window of RungeBot.')).toBeNull();
    const frame = player();
    await userEvent.click(screen.getByRole('link', { name: 'Lists' }));
    const close = await screen.findByRole('button', { name: 'Stop listening in RungeBot' });
    expect(player()).toBe(frame);
    const box = screen.getByRole('region', { name: 'Music player' });
    within(box).getByText('Song 1');
    expect(parseInt(box.style.width, 10)).toBeGreaterThanOrEqual(200);
    expect(parseInt(box.style.height, 10)).toBeGreaterThanOrEqual(200);
    const bar = close.parentElement!;
    bar.setPointerCapture = () => undefined;
    const { left, top } = box.style;
    fireEvent.pointerDown(bar, { clientX: parseInt(left, 10) + 10, clientY: parseInt(top, 10) + 10, pointerId: 1 });
    fireEvent.pointerMove(bar, { clientX: 110, clientY: 90, pointerId: 1 });
    fireEvent.pointerUp(bar, { clientX: 110, clientY: 90, pointerId: 1 });
    expect([box.style.left, box.style.top]).toEqual(['100px', '80px']);
    // Its corner makes it larger, with the same shape, and never too small.
    const corner = screen.getByTestId('music-player-resize');
    corner.setPointerCapture = () => undefined;
    const pull = (x: number) => {
      fireEvent.pointerDown(corner, { clientX: 400, clientY: 300, pointerId: 1 });
      fireEvent.pointerMove(corner, { clientX: 400 + x, clientY: 300, pointerId: 1 });
      fireEvent.pointerUp(corner, { clientX: 400 + x, clientY: 300, pointerId: 1 });
      return [box.style.left, box.style.top, box.style.width, box.style.height];
    };
    expect(pull(160)).toEqual(['100px', '80px', '480px', '336px']);
    expect(pull(-900)).toEqual(['100px', '80px', '320px', '236px']);
    // Never outside the window, wherever it is dropped.
    fireEvent.pointerDown(bar, { clientX: 110, clientY: 90, pointerId: 1 });
    fireEvent.pointerMove(bar, { clientX: 9000, clientY: -500, pointerId: 1 });
    fireEvent.pointerUp(bar, { clientX: 9000, clientY: -500, pointerId: 1 });
    expect(parseInt(box.style.left, 10) + parseInt(box.style.width, 10)).toBeLessThanOrEqual(window.innerWidth);
    expect(parseInt(box.style.top, 10)).toBeGreaterThanOrEqual(0);
    await userEvent.click(close);
    await waitFor(() => expect(player()).toBeNull());
  });

  it('goes on after the page is loaded again, and stops when the server says it is over', async () => {
    sessionStorage.setItem(LISTENING, JSON.stringify({ channelId: CHANNEL, url: PLAYER }));
    const state = musicState({ queue: [song(1)], listening: true });
    mockListen(state);
    const events = mockPanelEvents();
    await openPage();
    await waitFor(() => expect(player()?.src).toBe(PLAYER));
    // The channel went live.
    state.listening = false;
    events.send({ type: 'channel.changed', channelId: CHANNEL, resource: 'music' });
    await waitFor(() => expect(player()).toBeNull(), { timeout: 3_000 });
    expect(sessionStorage.getItem(LISTENING)).toBeNull();
  });

  it('says why it cannot be turned on', async () => {
    mockListen(musicState(), { fail: 'The channel has no overlay.' });
    await openPage();
    await userEvent.click(await toggle());
    await findToast('The channel has no overlay.');
    expect(player()).toBeNull();
  });

  it.each([true, false])('says that the overlay is silent only while live (%s)', async (online) => {
    mockListen(musicState({ queue: [song(1)], listening: true }));
    network.use(http.get('/api/channels/:channelId/status', () => HttpResponse.json({ running: true, online, paused: null })));
    await openPage();
    await screen.findByText('Playing in RungeBot');
    if (online) await screen.findByText(/^You are live: your stream only has this music/);
    else expect(screen.queryByText(/^You are live/)).toBeNull();
  });

  it('shows it on, without a player, while another window plays', async () => {
    mockListen(musicState({ queue: [song(1)], listening: true }));
    await openPage();
    await screen.findByText('It is playing in another window of RungeBot.');
    expect(player()).toBeNull();
    expect((await toggle()).getAttribute('aria-checked')).toBe('true');
  });

  it('takes the music, paused, when the window that played it was closed', async () => {
    const state = musicState({ queue: [song(1)], listening: true, playerConnected: false, settings: { paused: true } });
    const asked = mockListen(state);
    await openPage();
    await waitFor(() => expect(player()?.src).toBe(PLAYER), { timeout: 3_000 });
    expect(asked).toEqual([true]);
    expect(screen.queryByText('It is playing in another window of RungeBot.')).toBeNull();
    expect((await toggle()).getAttribute('aria-checked')).toBe('true');
    screen.getByRole('button', { name: 'Play' });
  });

  it('asks only once when it cannot take it, and not while the other window may come back', async () => {
    const state = musicState({ queue: [song(1)], listening: true, playerConnected: false });
    const asked = mockListen(state, { fail: 'The channel has no overlay.' });
    const events = mockPanelEvents();
    await openPage();
    await toggle();
    expect(screen.queryByText('It is playing in another window of RungeBot.')).toBeNull();
    await new Promise((resolve) => { setTimeout(resolve, 1_200); });
    expect(asked).toEqual([]);
    state.settings.paused = true;
    events.send({ type: 'channel.changed', channelId: CHANNEL, resource: 'music' });
    await waitFor(() => expect(asked).toEqual([true]), { timeout: 3_000 });
    await new Promise((resolve) => { setTimeout(resolve, 1_500); });
    expect(asked).toEqual([true]);
  });

  it('takes the music from the floating window of the desktop app, and tells it what plays', async () => {
    const setListening = vi.fn(async () => undefined);
    vi.stubGlobal('rungeDesktop', { takeListening: async () => ({ channelId: CHANNEL, url: PLAYER }), setListening, getUpdate: async () => ({ status: 'none' }), onUpdate: () => () => undefined, onCloseRequested: () => () => undefined, setUnsavedChanges: async () => undefined });
    mockListen(musicState({ queue: [song(1)], listening: true }));
    await openPage();
    await waitFor(() => expect(player()?.src).toBe(PLAYER));
    expect(setListening).toHaveBeenLastCalledWith({ channelId: CHANNEL, url: PLAYER }, 'RungeBot · Music');
    vi.unstubAllGlobals();
  });
});

describe('importing a playlist of Spotify', () => {
  const ID = '37i9dQZF1DXcBWIGoYBM5M';

  it('knows the links of playlists', () => {
    for (const link of [
      `https://open.spotify.com/playlist/${ID}`, ` https://open.spotify.com/intl-es/playlist/${ID}?si=abc `, `open.spotify.com/playlist/${ID}`,
      `https://open.spotify.com/embed/playlist/${ID}`, `https://open.spotify.com/user/somebody/playlist/${ID}`, `spotify:playlist:${ID}`,
    ]) expect(spotifyPlaylist(link)).toBe(ID);
    for (const text of [`https://open.spotify.com/track/${ID}`, `https://evil.test/playlist/${ID}`, `https://open.spotify.com/playlist/${ID}x`, 'https://open.spotify.com/playlist/1', 'never gonna', '']) {
      expect(spotifyPlaylist(text)).toBeUndefined();
    }
  });

  const send = async (result: () => Response) => {
    mockMusic(musicState());
    const bodies: unknown[] = [];
    network.use(http.post('/api/channels/:id/music/playlist/import', async ({ request }) => { bodies.push(await request.json()); return result(); }));
    await openPage();
    await userEvent.type(await screen.findByRole('textbox', { name: 'Song name or link' }), `https://open.spotify.com/playlist/${ID}`);
    expect(screen.queryByRole('button', { name: 'To the queue' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Import the playlist into mine' }));
    return bodies;
  };

  it('adds everything at once and says how many of them were added', async () => {
    const bodies = await send(() => HttpResponse.json({ added: 15, repeated: 0, unplayable: 5, noRoom: 0, failed: 0 }));
    await findToast('15 of 20 songs added to your playlist.');
    expect(bodies).toEqual([{ spotifyPlaylistId: ID }]);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Song name or link' }).value).toBe('');
  });

  it('says how to bring the rest of a long one', async () => {
    await send(() => HttpResponse.json({ added: 97, repeated: 1, unplayable: 2, noRoom: 0, failed: 0 }));
    await findToast('97 of 100 songs added to your playlist. 1 was already there. Only the first 100 are imported: if it has more, split it on Spotify and import each part.');
  });

  it('keeps the link when it could not be read', async () => {
    await send(() => HttpResponse.json({ message: 'That Spotify playlist is private or does not exist.' }, { status: 400 }));
    await findToast('That Spotify playlist is private or does not exist.');
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Song name or link' }).value).toContain(ID);
  });
});

describe('exporting the playlist', () => {
  const open = async (songs: object[]) => {
    mockMusic(musicState());
    network.use(http.get('/api/channels/:id/music/playlist', () => HttpResponse.json(songs)));
    await openPage();
    await screen.findByRole('textbox', { name: 'Song name or link' });
  };

  it('saves a file that the import takes', async () => {
    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => { blobs.push(blob as Blob); return 'blob:playlist'; });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await open([{ id: 1, provider: 'youtube', trackId: 'Song-000001', title: 'Song 1', artist: 'Artist' }]);
    await userEvent.click(await screen.findByRole('button', { name: 'Export your playlist' }));
    expect(click).toHaveBeenCalledOnce();
    expect(JSON.parse(await blobs[0]!.text())).toEqual({
      music: { commands: [], disabledShortcuts: [], playlist: [{ provider: 'youtube', trackId: 'Song-000001', title: 'Song 1', artist: 'Artist' }] },
    });
    vi.restoreAllMocks();
  });

  it('is not offered without songs', async () => {
    await open([]);
    expect(screen.queryByRole('button', { name: 'Export your playlist' })).toBeNull();
  });
});

describe('importing a playlist of YouTube', () => {
  const LINK = 'https://www.youtube.com/playlist?list=PLmine';
  const destroyed = vi.fn();

  let videos: string[] = [];

  /** YouTube's player with this playlist. The page loads it once, so it is the same one for every test. */
  const mockPlayer = (playlist: string[]) => {
    videos = playlist;
    class Player {
      private readonly events: { onReady: () => void; onStateChange: (event: { data: number }) => void };
      constructor(_node: HTMLElement, options: { events: Player['events'] }) {
        this.events = options.events;
        window.setTimeout(() => this.events.onReady());
      }
      cuePlaylist({ list }: { list: string }) {
        expect(list).toBe('PLmine');
        this.events.onStateChange({ data: 5 });
      }
      getPlaylist() { return videos; }
      destroy() { destroyed(); }
    }
    vi.stubGlobal('YT', { Player });
  };
  const mockImport = (result: object) => {
    const bodies: unknown[] = [];
    network.use(http.post('/api/channels/:id/music/playlist/import', async ({ request }) => {
      bodies.push(await request.json());
      return HttpResponse.json(result);
    }));
    return bodies;
  };
  const writeLink = async () => {
    await userEvent.type(await screen.findByRole('textbox', { name: 'Song name or link' }), LINK);
    expect(screen.queryByRole('button', { name: 'To the queue' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Import the playlist into mine' }));
  };

  beforeEach(() => destroyed.mockClear());
  afterEach(() => { vi.unstubAllGlobals(); });

  it('reads it without a key and says what was added and what was not', async () => {
    mockPlayer(['a', 'b', 'c', 'd']);
    mockMusic(musicState());
    const bodies = mockImport({ added: 1, repeated: 2, unplayable: 1, noRoom: 0, failed: 0 });
    await openPage();
    await writeLink();
    await findToast('1 song added to your playlist. 2 were already there. 1 cannot be played outside YouTube.');
    expect(bodies).toEqual([{ provider: 'youtube', trackIds: ['a', 'b', 'c', 'd'] }]);
    expect(destroyed).toHaveBeenCalledOnce();
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Song name or link' }).value).toBe('');
  });

  it('lets the person choose between the video of the link and its whole playlist', async () => {
    mockPlayer(['a', 'b']);
    const writes = mockMusic(musicState());
    const bodies = mockImport({ added: 2, repeated: 0, unplayable: 0, noRoom: 0, failed: 0 });
    await openPage();
    const link = 'https://www.youtube.com/watch?v=aaaaaaaaaa1&list=PLmine';
    const field = await screen.findByRole('textbox', { name: 'Song name or link' });
    await userEvent.type(field, link);
    await userEvent.click(screen.getByRole('button', { name: 'Import its whole playlist into mine' }));
    await findToast('2 songs added to your playlist.');
    expect(bodies).toEqual([{ provider: 'youtube', trackIds: ['a', 'b'] }]);
    expect(writes).toEqual([]);
    await userEvent.type(field, link);
    await userEvent.click(screen.getByRole('button', { name: 'To the queue' }));
    await waitFor(() => expect(writes).toEqual([{ method: 'POST', path: 'queue', body: { song: link } }]));
  });

  describe('with more songs than the player gives', () => {
    const first = Array.from({ length: 200 }, (_, index) => `v${index}`);
    beforeEach(() => {
      mockPlayer(first);
      mockMusic(musicState());
    });

    it('leaves it to the server, which reads it whole', async () => {
      const bodies = mockImport({ added: 640, repeated: 0, unplayable: 0, noRoom: 0, failed: 0 });
      await openPage();
      await writeLink();
      await findToast('640 songs added to your playlist.');
      expect(bodies).toEqual([{ provider: 'youtube', playlistId: 'PLmine' }]);
    });

    it('says when only the first ones were imported', async () => {
      mockImport({ added: 990, repeated: 10, unplayable: 0, noRoom: 0, failed: 0 });
      await openPage();
      await writeLink();
      await findToast('990 songs added to your playlist. 10 were already there. Only the first 1000 of each YouTube playlist are imported.');
    });

    it('imports the ones of the player when the server cannot read it', async () => {
      const bodies: unknown[] = [];
      network.use(http.post('/api/channels/:id/music/playlist/import', async ({ request }) => {
        bodies.push(await request.json());
        return bodies.length === 1
          ? HttpResponse.json({ message: 'YouTube is not answering. Try again in a moment.' }, { status: 400 })
          : HttpResponse.json({ added: 200, repeated: 0, unplayable: 0, noRoom: 0, failed: 0 });
      }));
      await openPage();
      await writeLink();
      await findToast('200 songs added to your playlist. Only the first 200 of each YouTube playlist are imported.');
      expect(bodies).toEqual([{ provider: 'youtube', playlistId: 'PLmine' }, { provider: 'youtube', trackIds: first }]);
    });
  });

  it('leaves the ones the player refuses to the server', async () => {
    mockPlayer([]);
    mockMusic(musicState());
    const bodies = mockImport({ added: 13, repeated: 0, unplayable: 0, noRoom: 0, failed: 0 });
    await openPage();
    await writeLink();
    await findToast('13 songs added to your playlist.');
    expect(bodies).toEqual([{ provider: 'youtube', playlistId: 'PLmine' }]);
  });

  it.each([
    ['That playlist is private, empty, or does not exist.', 'That playlist could not be read: it is private, empty, or does not exist. Make it public or unlisted on YouTube.'],
    ['YouTube does not let that playlist be read outside its site.', 'YouTube does not let that playlist be read outside its site. Whoever made it can allow embedding it in its settings on YouTube, or you can add its songs one by one.'],
  ])('says why it could not be read, and keeps the link (%s)', async (message, toast) => {
    mockPlayer([]);
    mockMusic(musicState());
    network.use(http.post('/api/channels/:id/music/playlist/import', () => HttpResponse.json({ message }, { status: 400 })));
    await openPage();
    await writeLink();
    await findToast(toast);
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Song name or link' }).value).toBe(LINK);
  });
});
