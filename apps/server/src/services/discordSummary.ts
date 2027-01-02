import type { Repositories } from '@runge-bot/core/domain/ports';
import { createStreamSummaryService } from '@runge-bot/core/useCases/streamSummary';
import logger from '@runge-bot/core/utils/logger';
import type { AccountTokenStore } from '@runge-bot/twitch/auth';
import { postDiscordPicture } from './discord';
import { drawSummaryPicture } from './summaryPicture';
import { fetchSummaryPhotos } from './summaryPhotos';

/** The picture goes this long after a stream ends (a dropped connection is back by then), and never after a day. */
export const SHARE_AFTER_MS = 15 * 60 * 1000;
export const SHARE_UNTIL_MS = 24 * 60 * 60 * 1000;
const CHECK_MS = 60_000;
const MAX_ATTEMPTS = 3;

/**
 * Posts the summary of each finished stream in Discord, for the channels that share it on their own. It needs no
 * panel open: the picture is drawn here.
 */
export const createSummarySharer = ({ repos, tokens }: { repos: Repositories; tokens: AccountTokenStore }) => {
  const summaries = createStreamSummaryService(repos);
  const attempts = new Map<string, number>();

  const shareChannel = async (channelId: number, twitchId: string, name: string, now: number): Promise<void> => {
    const settings = await repos.discord.getSettings(channelId);
    if (!settings.shareSummary) return;
    const { summary } = await summaries.getAt(channelId, twitchId, 0);
    if (!summary || (settings.sharedStream ?? 0) >= summary.startedAt) return;
    // A quiet one, without three people for the podium, only goes on its own if asked to.
    if (!settings.shareQuiet && summary.chatters.length < 3) return;
    const age = now - summary.endedAt;
    const key = `${channelId}:${summary.startedAt}`;
    if (age < SHARE_AFTER_MS || age >= SHARE_UNTIL_MS || (attempts.get(key) ?? 0) >= MAX_ATTEMPTS) return;
    const webhook = await repos.discord.getWebhook(channelId, settings.summaryChannelId);
    if (!webhook) return;
    attempts.set(key, (attempts.get(key) ?? 0) + 1);
    const language = settings.language ?? 'en';
    const photos = await fetchSummaryPhotos(repos, tokens, name, summary);
    const picture = await drawSummaryPicture(summary, name, language, photos);
    // Marked first: a post whose answer is lost must not go twice.
    await repos.discord.saveSettings(channelId, { sharedStream: summary.startedAt });
    if (!await postDiscordPicture(webhook, settings.summaryMessage ?? '', picture, 'stream.png')) {
      await repos.discord.saveSettings(channelId, { sharedStream: settings.sharedStream });
    }
  };

  const share = async (now = Date.now()): Promise<void> => {
    for (const { id, twitchId, twitchUsername } of await repos.channels.getChannels()) {
      await shareChannel(id, twitchId, twitchUsername, now).catch((error: unknown) => logger.error(`Could not share the summary of ${twitchUsername} in Discord:`, error));
    }
  };

  let timer: ReturnType<typeof setInterval> | undefined;
  let running: Promise<void> | undefined;
  const check = () => {
    running ??= share().catch((error: unknown) => { logger.error('Could not look for summaries to share:', error); }).finally(() => { running = undefined; });
  };

  return {
    share,
    start: () => {
      timer = setInterval(check, CHECK_MS);
      timer.unref();
    },
    stop: async () => {
      clearInterval(timer);
      await running;
    },
  };
};
