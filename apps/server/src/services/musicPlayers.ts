import { randomBytes } from 'node:crypto';
import { musicOverlayMessageSchema, type MusicOverlayMessage, type MusicPlayerMessage } from '@runge-bot/contracts/music';
import type { MusicQueueItem, MusicSettings } from '@runge-bot/core/domain/music';
import { quoteSong } from '@runge-bot/core/services/music/musicChat';
import type { MusicService } from '@runge-bot/core/useCases/music';
import logger from '@runge-bot/core/utils/logger';
import type { OverlaySource } from '@runge-bot/contracts/overlay';
import type { OverlayConnection, OverlayListener } from './botEvents';

/** Playlist songs in a row that cannot be played before it stops trying (until something changes). */
const MAX_FAILED_PLAYLIST_SONGS = 5;
/** How long the player of RungeBot may be missing (it opens, the page reloads, the music moves to the floating window) before the music pauses. */
const PANEL_PLAYER_WAIT_MS = 15_000;
/** What the page that stops gets to go silent before another one starts, so the music never sounds in both. */
const HANDOVER_MS = 300;
/** The player says where the song goes this often at most (apps/overlay/src/music.ts). */
const MAX_PROGRESS_AGE_SECONDS = 5;

interface Player {
  connection: OverlayConnection;
  /** OBS shows its source (or the page is visible). */
  active: boolean;
  /** The browser refuses to play sound there. */
  blocked: boolean;
}

interface ChannelPlayers {
  players: Map<OverlayConnection, Player>;
  /** The one that plays: a channel may have the overlay open in several scenes. */
  chosen: Player | undefined;
  /** Where the song goes, so another overlay, or the same one when OBS opens it again, takes it from there. */
  progress: { itemId: number; seconds: number; at: number } | undefined;
  lastSong: MusicQueueItem | undefined;
  failedPlaylistSongs: number;
  /** The music sounds in RungeBot, in the page that has this key, and in no overlay. */
  listening: { key: string; timer: ReturnType<typeof setTimeout> | undefined } | undefined;
  /** The syncs of the channel, one at a time. */
  pending: Promise<void>;
}

export interface MusicPlayersOptions {
  /** What the bot says when it skips a song somebody asked for. */
  announce?: (channelId: number, message: string) => void;
  /** What the panel shows changed by itself: there is an overlay to play or there is none, or a song of the playlist started. */
  onChange?: (channelId: number) => void;
}

/**
 * Plays the queue of each channel in its overlays. The queue lives in the database: this only tells one of the open
 * overlays what to play (`sync`, after every change) and moves on when it says the song ended or failed. The broadcaster may
 * hear it in RungeBot instead (`listen`): the panel's player is then the only one, and no overlay sounds.
 */
export class MusicPlayers implements OverlayListener {
  private readonly channels = new Map<number, ChannelPlayers>();
  /** The channels whose overlay shows something with music of its own. */
  private readonly held = new Set<number>();

  constructor(private readonly music: MusicService, private readonly options: MusicPlayersOptions = {}) {}

  /** Whether the page that plays is open: the overlay, the music's own source, or the player of RungeBot. */
  public isConnected(channelId: number): boolean {
    return this.channels.get(channelId)?.chosen !== undefined;
  }

  public isListening(channelId: number): boolean {
    return this.channels.get(channelId)?.listening !== undefined;
  }

  /** Whether a page may play the music in RungeBot: the overlay's token alone, which OBS has, is not enough. */
  public isPanelKey(channelId: number, key: string | null): boolean {
    const listening = this.channels.get(channelId)?.listening;
    return listening !== undefined && listening.key === key;
  }

  /** Moves the music to RungeBot, at the second it goes by. Answers the key of the only page that may play it. */
  public listen(channelId: number): string {
    const channel = this.channelOf(channelId);
    this.closePanelPlayers(channel);
    const key = randomBytes(16).toString('hex');
    channel.listening = { key, timer: undefined };
    this.waitForPanelPlayer(channelId, channel);
    void this.sync(channelId);
    this.options.onChange?.(channelId);
    return key;
  }

  /** Gives the music back to the overlay. */
  public stopListening(channelId: number): void {
    const channel = this.channels.get(channelId);
    if (!channel?.listening) return;
    clearTimeout(channel.listening.timer);
    channel.listening = undefined;
    this.closePanelPlayers(channel);
    void this.sync(channelId);
    this.options.onChange?.(channelId);
  }

  private hasPanelPlayer(channel: ChannelPlayers): boolean {
    return [...channel.players.keys()].some(({ source }) => source === 'panel');
  }

  private closePanelPlayers(channel: ChannelPlayers): void {
    clearTimeout(channel.listening?.timer);
    for (const { connection } of channel.players.values()) if (connection.source === 'panel') connection.close();
  }

  /**
   * No page plays it: unless one opens soon, the music pauses where it was, still in RungeBot, for the panel to take it up.
   * It never starts to sound in the overlay by itself.
   */
  private waitForPanelPlayer(channelId: number, channel: ChannelPlayers): void {
    if (!channel.listening) return;
    clearTimeout(channel.listening.timer);
    const { listening } = channel;
    listening.timer = setTimeout(() => {
      listening.timer = undefined;
      void this.pausePanel(channelId);
    }, PANEL_PLAYER_WAIT_MS);
    listening.timer.unref();
  }

  private async pausePanel(channelId: number): Promise<void> {
    try {
      await this.music.saveSettings(channelId, { paused: true });
    } catch (error) {
      logger.error('Could not pause the music of the panel:', error instanceof Error ? error.message : error);
    }
  }

  /** The browser refuses to play in the panel: the music pauses, and is the overlay's again. */
  private async losePanelPlayer(channelId: number, { listening }: ChannelPlayers): Promise<void> {
    if (!listening) return;
    await this.pausePanel(channelId);
    if (this.channels.get(channelId)?.listening === listening) this.stopListening(channelId);
  }

  /** Stops the music while something else sounds, without touching the pause of the channel. */
  public hold(channelId: number, held: boolean): void {
    if (this.held.has(channelId) === held) return;
    if (held) this.held.add(channelId);
    else this.held.delete(channelId);
    void this.sync(channelId);
  }

  /** Tells the overlays of the channel what to play now. Never rejects. */
  public sync(channelId: number): Promise<void> {
    const channel = this.channels.get(channelId);
    if (!channel) return Promise.resolve();
    channel.pending = channel.pending.then(() => this.send(channelId, channel)).catch((error: unknown) => {
      logger.error('Could not update the music of the overlay:', error instanceof Error ? error.message : error);
    });
    return channel.pending;
  }

  public overlayMessage(channelId: number, connection: OverlayConnection, raw: unknown): void {
    const parsed = musicOverlayMessageSchema.safeParse(raw);
    if (!parsed.success) return;
    this.handle(channelId, connection, parsed.data).catch((error: unknown) => {
      logger.error('Could not handle a music message of the overlay:', error instanceof Error ? error.message : error);
    });
  }

  public overlayClosed(channelId: number, connection: OverlayConnection): void {
    const channel = this.channels.get(channelId);
    if (!channel?.players.delete(connection)) return;
    if (connection.source === 'panel' && !this.hasPanelPlayer(channel)) this.waitForPanelPlayer(channelId, channel);
    if (channel.chosen?.connection === connection) {
      channel.chosen = undefined;
      // Another one takes the song, or the panel says there is none.
      if (channel.players.size) void this.sync(channelId);
      else this.options.onChange?.(channelId);
    }
  }

  private async handle(channelId: number, connection: OverlayConnection, message: MusicOverlayMessage): Promise<void> {
    if (message.type === 'MUSIC_READY') {
      const channel = this.channelOf(channelId);
      if (connection.source === 'panel' && channel.listening) {
        clearTimeout(channel.listening.timer);
        channel.listening.timer = undefined;
      }
      const known = channel.players.get(connection);
      if (known?.active === message.active) return;
      if (known) known.active = message.active;
      else {
        channel.failedPlaylistSongs = 0;
        channel.players.set(connection, { connection, active: message.active, blocked: false });
      }
      await this.sync(channelId);
      return;
    }
    const channel = this.channels.get(channelId);
    const player = channel?.players.get(connection);
    if (!channel || !player) return;
    if (message.type === 'MUSIC_BLOCKED') {
      player.blocked = true;
      if (connection.source === 'panel') await this.losePanelPlayer(channelId, channel);
      await this.sync(channelId);
      return;
    }
    // One that no longer plays can still be telling how its last song went.
    if (player !== channel.chosen) return;
    const [current] = await this.music.getQueue(channelId);
    if (current?.id !== message.id) return;
    switch (message.type) {
    case 'MUSIC_PROGRESS':
      channel.progress = { itemId: current.id, seconds: message.seconds, at: Date.now() };
      break;
    case 'MUSIC_STARTED':
      await this.checkStarted(channelId, channel, current, message);
      break;
    case 'MUSIC_ENDED':
      await this.music.finish(channelId, current.id);
      break;
    case 'MUSIC_ERROR':
      await this.fail(channelId, channel, current, 'it cannot be played outside YouTube');
      break;
    }
  }

  /** The length of a song is only known once it plays: the ones the channel does not take are skipped then. */
  private async checkStarted(
    channelId: number, channel: ChannelPlayers, current: MusicQueueItem, { duration, live }: { duration: number; live: boolean },
  ): Promise<void> {
    const { maxDurationSeconds } = await this.music.getSettings(channelId);
    if (live) await this.fail(channelId, channel, current, 'it is a live stream');
    else if (maxDurationSeconds !== null && duration > maxDurationSeconds) await this.fail(channelId, channel, current, 'it is too long');
    else channel.failedPlaylistSongs = 0;
  }

  private async fail(channelId: number, channel: ChannelPlayers, song: MusicQueueItem, reason: string): Promise<void> {
    if (!song.requester) channel.failedPlaylistSongs += 1;
    if (!await this.music.finish(channelId, song.id, { failed: true })) return;
    logger.info(`Song ${song.trackId} (${song.provider}) skipped: ${reason}.`);
    if (song.requester) this.options.announce?.(channelId, `${quoteSong(song)} was skipped: ${reason}.`);
  }

  private channelOf(channelId: number): ChannelPlayers {
    let channel = this.channels.get(channelId);
    if (!channel) {
      channel = { players: new Map(), chosen: undefined, progress: undefined, lastSong: undefined, failedPlaylistSongs: 0, listening: undefined, pending: Promise.resolve() };
      this.channels.set(channelId, channel);
    }
    return channel;
  }

  /** Keeps the overlay that plays unless it left, its scene went away and another shows, or the music changed of source. */
  private choose(channelId: number, channel: ChannelPlayers, source: OverlaySource): void {
    const usable = [...channel.players.values()].filter(({ blocked, connection }) => !blocked && connection.source === source);
    const stays = channel.chosen && usable.includes(channel.chosen) ? channel.chosen : undefined;
    const chosen = stays?.active ? stays : usable.find(({ active }) => active) ?? stays ?? usable[0];
    if (chosen === channel.chosen) return;
    const connected = !!channel.chosen;
    channel.chosen = chosen;
    if (connected !== !!chosen) this.options.onChange?.(channelId);
  }

  private async send(channelId: number, channel: ChannelPlayers): Promise<void> {
    const settings = await this.music.getSettings(channelId);
    const previous = channel.chosen;
    this.choose(channelId, channel, channel.listening ? 'panel' : settings.separateSource ? 'music' : 'alerts');
    let current: MusicQueueItem | undefined;
    if (settings.enabled) {
      [current] = await this.music.getQueue(channelId);
      if (!current && channel.chosen && channel.failedPlaylistSongs < MAX_FAILED_PLAYLIST_SONGS) {
        if (await this.music.fillFromPlaylist(channelId, channel.lastSong)) {
          [current] = await this.music.getQueue(channelId);
          this.options.onChange?.(channelId);
        }
      }
      if (current) channel.lastSong = current;
    } else {
      channel.failedPlaylistSongs = 0;
    }
    if (channel.progress?.itemId !== current?.id) channel.progress = undefined;
    // Started from the chat while no page plays it.
    if (channel.listening && !channel.listening.timer && !settings.paused && !this.hasPanelPlayer(channel)) this.waitForPanelPlayer(channelId, channel);
    const paused = settings.paused || this.held.has(channelId);
    const { seconds = 0, at = 0 } = channel.progress ?? {};
    // Since the last time the player said where it goes.
    const startSeconds = seconds + (paused || !at ? 0 : Math.min(MAX_PROGRESS_AGE_SECONDS, Math.floor((Date.now() - at) / 1000)));
    const { chosen } = channel;
    const tell = (player: Player, song?: MusicQueueItem) => player.connection.send(JSON.stringify(this.message({ ...settings, paused }, song, startSeconds)));
    for (const player of channel.players.values()) if (player !== chosen) tell(player);
    if (!chosen) return;
    if (previous && previous !== chosen && current && !paused) await new Promise((resolve) => { setTimeout(resolve, HANDOVER_MS); });
    tell(chosen, current);
  }

  private message(settings: MusicSettings, song: MusicQueueItem | undefined, startSeconds: number): MusicPlayerMessage {
    return {
      type: 'MUSIC_STATE',
      song: song ? { id: song.id, provider: song.provider, trackId: song.trackId, startSeconds } : null,
      paused: settings.paused,
      volume: settings.volume,
      visible: settings.videoVisible,
      layout: settings.layout,
    };
  }
}
