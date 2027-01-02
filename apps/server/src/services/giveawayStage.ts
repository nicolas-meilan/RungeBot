import { CRY_BLOW_SECONDS, GIVEAWAY_READY, MAX_BATTLE_PLAYERS, MAX_LOBBY_PLAYERS, VICTORY_SECONDS, type BattlePlayer, type BattleStage, type BattleStreamer, type GiveawayOverlayMessage } from '@runge-bot/contracts/battle';
import type { Giveaway, GiveawayEntry } from '@runge-bot/core/domain/giveaway';
import type { GiveawayRepository } from '@runge-bot/core/domain/ports';
import { describeGiveawayCancelled, describeGiveawayPhase, describeGiveawayRemoved } from '@runge-bot/core/services/giveaways/giveawayChat';
import { giveawayPhaseEnd, type GiveawayService } from '@runge-bot/core/useCases/giveaways';
import logger from '@runge-bot/core/utils/logger';
import type { OverlayConnection, OverlayListener } from './botEvents';

/** The changes that come together, when many people join, are shown together. */
const SYNC_WAIT_MS = 500;
/** People removed within this time of each other are told in one message. */
const REMOVED_WAIT_MS = 5000;
const AVATARS_AT_ONCE = 100;
/** When Twitch does not answer, the drawn faces stay a while. */
const AVATARS_RETRY_MS = 30_000;
/** The picture of the streamer is asked again after a while, and sooner when Twitch did not give it. */
const STREAMER_FRESH_MS = 60 * 60_000;
/** The battle does not wait longer for Twitch to say who the streamer is. */
const STREAMER_WAIT_MS = 2_000;
/** With this many people each one is drawn small: their big picture would only be more to download. */
const CROWD = 60;
/** An overlay that opens later than this has nothing left to see of a victory. */
const VICTORY_SHOWN_MS = (CRY_BLOW_SECONDS + VICTORY_SECONDS) * 1000;

interface ChannelStage {
  overlays: Set<OverlayConnection>;
  /** The syncs of the channel, one at a time. */
  pending: Promise<void>;
  waiting: ReturnType<typeof setTimeout> | undefined;
  syncedAt: number;
  /** Ends the phase that ends by itself. */
  clock: ReturnType<typeof setTimeout> | undefined;
  /** Says who won when the battle shows it. */
  voice: ReturnType<typeof setTimeout> | undefined;
  /** Who was removed and the chat was not told yet. */
  removed: string[];
  removing: ReturnType<typeof setTimeout> | undefined;
  /** The last phase the chat heard of. */
  told: string | undefined;
  /** What the overlays have. */
  shown: string | undefined;
  streamer: BattleStreamer | undefined;
  streamerAt: number;
  askingStreamer: Promise<void> | undefined;
  avatarsAt: number;
  askingAvatars: boolean;
}

export interface GiveawayStageOptions {
  announce?: (channelId: number, message: string) => void;
  /** Somebody won, and the overlay has shown it. */
  won?: (channelId: number, giveaway: Giveaway) => void;
  /** Something the panel shows changed. */
  onChange?: (channelId: number) => void;
  /** The music of the channel stops for the battle, and goes on after it. */
  holdMusic?: (channelId: number, hold: boolean) => void;
  /** The avatars of up to 100 accounts by Twitch ID; undefined when they cannot be asked now. */
  fetchAvatars?: (channelId: number, twitchIds: string[]) => Promise<ReadonlyMap<string, string | null> | undefined>;
  /** The owner of the channel, whom a battle may show; without the picture when it cannot be asked now. */
  fetchStreamer?: (channelId: number) => Promise<BattleStreamer | undefined>;
}

const smaller = (url: string): string => url.replace(/-300x300(\.\w+)$/, '-70x70$1');

const toPlayer = ({ name, color, avatarUrl }: GiveawayEntry, small: boolean): BattlePlayer => ({
  name,
  ...(color ? { color } : {}),
  ...(avatarUrl ? { avatar: small ? smaller(avatarUrl) : avatarUrl } : {}),
});

/**
 * Runs the current giveaway of each channel: keeps its time, tells the chat each phase, and sends the battle to the open
 * overlays. Everything is in the database, so it goes on after a restart; this only reads it again after every change (`sync`).
 */
export class GiveawayStage implements OverlayListener {
  private readonly channels = new Map<number, ChannelStage>();
  private stopped = false;

  constructor(
    private readonly giveaways: GiveawayService,
    private readonly repo: Pick<GiveawayRepository, 'getActiveChannels' | 'getPeopleWithoutAvatar' | 'setAvatars'>,
    private readonly options: GiveawayStageOptions = {},
  ) {}

  /** Nest calls it when the server starts. */
  async onApplicationBootstrap(): Promise<void> {
    for (const channelId of await this.repo.getActiveChannels()) {
      await this.giveaways.restartCry(channelId);
      const current = await this.giveaways.getCurrent(channelId);
      // The chat already heard of it.
      if (current) this.channelOf(channelId).told = this.keyOf(current);
      this.sync(channelId);
    }
  }

  /** Nest calls it when the server stops. */
  beforeApplicationShutdown(): void {
    this.stopped = true;
    for (const { waiting, clock, voice, removing } of this.channels.values()) {
      clearTimeout(waiting);
      clearTimeout(clock);
      clearTimeout(voice);
      clearTimeout(removing);
    }
  }

  /** Something of the giveaway of the channel changed. */
  sync(channelId: number): void {
    const channel = this.channelOf(channelId);
    if (channel.waiting || this.stopped) return;
    channel.waiting = setTimeout(() => {
      channel.waiting = undefined;
      channel.syncedAt = Date.now();
      this.run(channel, () => this.update(channelId, channel));
    }, Math.max(0, channel.syncedAt + SYNC_WAIT_MS - Date.now()));
  }

  /** A fight of made-up people in the overlays of the channel. */
  async test(channelId: number, url: string, lang: 'es' | 'en'): Promise<void> {
    const streamer = await this.getStreamer(channelId);
    this.send(this.channelOf(channelId).overlays, { type: 'GIVEAWAY_TEST', url, lang, ...(streamer ? { streamer } : {}) });
  }

  /** The owner of the channel, as Twitch shows them. It never fails nor takes long: a late picture comes with the next change. */
  async getStreamer(channelId: number): Promise<BattleStreamer | undefined> {
    const channel = this.channelOf(channelId);
    const fresh = channel.streamer?.avatar ? STREAMER_FRESH_MS : AVATARS_RETRY_MS;
    if (this.options.fetchStreamer && !channel.askingStreamer && Date.now() - channel.streamerAt >= fresh) {
      channel.askingStreamer = this.options.fetchStreamer(channelId).then((streamer) => {
        // Without a picture now, the one from before is still good.
        if (streamer?.avatar || !channel.streamer?.avatar) channel.streamer = streamer;
      }).catch((error: unknown) => {
        logger.warn('Could not read who the streamer of a giveaway is:', error instanceof Error ? error.message : error);
      }).finally(() => {
        channel.streamerAt = Date.now();
        channel.askingStreamer = undefined;
      });
    }
    if (channel.askingStreamer && !channel.streamer) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([channel.askingStreamer, new Promise<void>((resolve) => { timer = setTimeout(resolve, STREAMER_WAIT_MS); })]);
      clearTimeout(timer);
    }
    return channel.streamer;
  }

  /** Tells the chat, when it was already waiting for a winner. */
  cancelled(channelId: number, giveaway: Giveaway): void {
    if (giveaway.phase === 'fight' || giveaway.phase === 'cry') this.options.announce?.(channelId, describeGiveawayCancelled(giveaway));
  }

  /** Tells the chat who the panel took out: the ones removed one after the other, together. */
  removed(channelId: number, giveaway: Giveaway, name: string): void {
    const channel = this.channelOf(channelId);
    channel.removed.push(name);
    clearTimeout(channel.removing);
    channel.removing = setTimeout(() => {
      this.options.announce?.(channelId, describeGiveawayRemoved(giveaway, channel.removed.splice(0)));
    }, REMOVED_WAIT_MS);
  }

  /** What a page has to show now; null when there is nothing. */
  async getStage(channelId: number, giveaway: Giveaway): Promise<BattleStage | null> {
    const { round, battle, language, phase, prize, command, fightSeconds, crySeconds, foughtAt, fallen, cry } = giveaway;
    if (!battle) return null;
    const lobby = phase === 'open' || phase === 'closed';
    const [count, people, streamer] = await Promise.all([
      this.giveaways.countPeople(giveaway),
      lobby ? this.giveaways.getLastPeople(giveaway, MAX_LOBBY_PLAYERS).then((last) => last.reverse()) : this.giveaways.getFighters(giveaway, MAX_BATTLE_PLAYERS),
      this.getStreamer(channelId),
    ]);
    return {
      round: `${giveaway.createdAt}-${round}`,
      url: battle.url,
      lang: language,
      phase: lobby ? 'lobby' : phase === 'cry' ? 'fight' : phase,
      title: prize,
      command: `!${command}`,
      ...(streamer ? { streamer } : {}),
      count,
      players: people.map((entry, index) => toPlayer(entry, !lobby && index > 0 && people.length > CROWD)),
      seconds: fightSeconds,
      cry: crySeconds,
      elapsed: lobby ? 0 : (Date.now() - foughtAt) / 1000,
      ...(fallen ? { fallen: toPlayer(fallen, false) } : {}),
      ...(cry === null ? {} : { text: cry }),
    };
  }

  overlayMessage(channelId: number, connection: OverlayConnection, message: unknown): void {
    if ((message as { type?: unknown } | null)?.type !== GIVEAWAY_READY || connection.source !== 'alerts') return;
    const channel = this.channelOf(channelId);
    channel.overlays.add(connection);
    this.run(channel, async () => {
      const current = await this.giveaways.getCurrent(channelId);
      this.send([connection], { type: 'GIVEAWAY_STATE', stage: current ? await this.visibleStage(channelId, current) : null });
      this.holdMusic(channelId, channel, current);
    });
  }

  overlayClosed(channelId: number, connection: OverlayConnection): void {
    const channel = this.channels.get(channelId);
    if (!channel?.overlays.delete(connection) || channel.overlays.size) return;
    this.options.holdMusic?.(channelId, false);
  }

  private channelOf(channelId: number): ChannelStage {
    let channel = this.channels.get(channelId);
    if (!channel) {
      channel = {
        overlays: new Set(), pending: Promise.resolve(), waiting: undefined, syncedAt: 0, clock: undefined, voice: undefined, removed: [], removing: undefined, told: undefined, shown: undefined,
        streamer: undefined, streamerAt: 0, askingStreamer: undefined, avatarsAt: 0, askingAvatars: false,
      };
      this.channels.set(channelId, channel);
    }
    return channel;
  }

  private run(channel: ChannelStage, work: () => Promise<void>): void {
    channel.pending = channel.pending.then(() => (this.stopped ? undefined : work())).catch((error: unknown) => {
      logger.error('Could not update the giveaway:', error instanceof Error ? error.message : error);
    });
  }

  private send(overlays: Iterable<OverlayConnection>, message: GiveawayOverlayMessage): void {
    const payload = JSON.stringify(message);
    for (const overlay of overlays) overlay.send(payload);
  }

  /** What an overlay that opens now has to show: not a victory that already ended. */
  private async visibleStage(channelId: number, giveaway: Giveaway): Promise<BattleStage | null> {
    return giveaway.phase === 'won' && Date.now() - giveaway.phaseAt > VICTORY_SHOWN_MS ? null : this.getStage(channelId, giveaway);
  }

  private keyOf({ createdAt, round, phase }: Giveaway): string {
    return `${createdAt}-${round}-${phase}`;
  }

  private async update(channelId: number, channel: ChannelStage): Promise<void> {
    await this.giveaways.advance(channelId);
    const current = await this.giveaways.getCurrent(channelId);
    clearTimeout(channel.clock);
    const end = current && giveawayPhaseEnd(current);
    // A defeat whose time ended and is still here has nobody left for a rematch.
    if (end !== undefined && (current?.phase !== 'lost' || end > Date.now())) channel.clock = setTimeout(() => this.sync(channelId), Math.max(0, end - Date.now()) + 5);

    this.announce(channelId, channel, current);
    if (channel.overlays.size) {
      const stage = current ? await this.visibleStage(channelId, current) : null;
      // Of a fight nothing changes but its time, which each page keeps.
      const shown = JSON.stringify(stage && { ...stage, elapsed: 0 });
      if (shown !== channel.shown) this.send(channel.overlays, { type: 'GIVEAWAY_STATE', stage });
      channel.shown = shown;
    }
    this.holdMusic(channelId, channel, current);
    this.options.onChange?.(channelId);
    if (current?.battle && (current.phase === 'open' || current.phase === 'closed')) this.askAvatars(channelId, channel, current);
  }

  private announce(channelId: number, channel: ChannelStage, current: Giveaway | undefined): void {
    const key = current && this.keyOf(current);
    if (key === channel.told) return;
    channel.told = key;
    if (!current) return;
    const message = describeGiveawayPhase(current);
    if (!message) return;
    const say = () => {
      this.options.announce?.(channelId, message);
      if (current.phase === 'won') this.options.won?.(channelId, current);
    };
    // The chat hears who won when the overlay shows it, not while the last blow is in the air.
    const wait = current.phase === 'won' && current.crySeconds && current.battle ? CRY_BLOW_SECONDS * 1000 : 0;
    if (!wait) say();
    else channel.voice = setTimeout(say, wait);
  }

  /** From the fight until the victory ended, or until a rematch or the end of the giveaway after a defeat, whose page has music of its own. */
  private holdMusic(channelId: number, channel: ChannelStage, current: Giveaway | undefined): void {
    const victoryLeft = current?.phase === 'won' ? current.phaseAt + VICTORY_SHOWN_MS - Date.now() : 0;
    const hold = !!current?.battle && channel.overlays.size > 0 && (['fight', 'cry', 'lost'].includes(current.phase) || victoryLeft > 0);
    this.options.holdMusic?.(channelId, hold);
    if (victoryLeft <= 0) return;
    clearTimeout(channel.clock);
    channel.clock = setTimeout(() => this.run(channel, async () => this.holdMusic(channelId, channel, await this.giveaways.getCurrent(channelId))), victoryLeft + 5);
  }

  /** The faces of who joined, a hundred at a time, while the sign-up goes on: the fight begins with the ones it has. */
  private askAvatars(channelId: number, channel: ChannelStage, { id }: Giveaway): void {
    if (channel.askingAvatars || Date.now() < channel.avatarsAt || !this.options.fetchAvatars) return;
    channel.askingAvatars = true;
    void (async () => {
      const people = await this.repo.getPeopleWithoutAvatar(id, AVATARS_AT_ONCE);
      if (!people.length) return;
      const avatars = await this.options.fetchAvatars?.(channelId, people.map(({ twitchId }) => twitchId));
      if (avatars) await this.repo.setAvatars(id, avatars);
      else channel.avatarsAt = Date.now() + AVATARS_RETRY_MS;
      if (avatars && !this.stopped) this.sync(channelId);
    })().catch((error: unknown) => {
      logger.error('Could not save the avatars of the giveaway:', error instanceof Error ? error.message : error);
    }).finally(() => { channel.askingAvatars = false; });
  }
}
