import { getPanelDir } from '@runge-bot/config/paths';
import type { Giveaway } from '@runge-bot/core/domain/giveaway';
import type { Repositories } from '@runge-bot/core/domain/ports';
import logger from '@runge-bot/core/utils/logger';
import path from 'node:path';
import type { BattleCatalog } from './battleCatalog';
import { postDiscordMessage, postDiscordPicture } from './discord';
import { drawWinnerPicture } from './winnerPicture';

const TIMEOUT_MS = 5_000;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

const TEXTS = {
  es: { heading: 'Ganador del sorteo', message: '🏆 ¡{WINNER} ganó el sorteo de {PRIZE} entre {PEOPLE} personas!' },
  en: { heading: 'Giveaway winner', message: '🏆 {WINNER} won the giveaway of {PRIZE} among {PEOPLE} people!' },
};

const download = async (url: string): Promise<Buffer | null> => {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!response.ok) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    return bytes.length <= MAX_IMAGE_BYTES ? bytes : null;
  } catch {
    return null;
  }
};

/** Their underscores and the like are part of the name, not Discord's marks. */
const escapeName = (name: string): string => name.replace(/([\\_*~`|])/g, '\\$1');

/** Inside a link the name goes as it is. */
export const winnerMessage = (template: string, { winner, prize, people }: { winner: string; prize: string; people: number }): string => (
  template.replace(/(\/)?\{(WINNER|PRIZE|PEOPLE)\}/g, (_match, slash: string | undefined, name: string) => (
    (slash ?? '') + (name === 'PRIZE' ? prize : name === 'PEOPLE' ? String(people) : slash ? winner : escapeName(winner))
  ))
);

/** Posts who won a giveaway, for the channels that announce it. It never rejects. */
export const createWinnerAnnouncer = ({ repos, battles, countPeople }: {
  repos: Pick<Repositories, 'discord'>;
  battles: Pick<BattleCatalog, 'find'>;
  countPeople: (giveaway: Giveaway) => Promise<number>;
}) => async (channelId: number, giveaway: Giveaway): Promise<void> => {
  try {
    const { finalist, prize, battle } = giveaway;
    const settings = await repos.discord.getSettings(channelId);
    if (!settings.shareWinners || !finalist) return;
    const webhook = await repos.discord.getWebhook(channelId, settings.winnerChannelId);
    if (!webhook) return;
    // What RungeBot writes goes in the language chosen for Discord.
    const language = settings.language ?? giveaway.language;
    const values = { winner: finalist.name, prize, people: await countPeople(giveaway) };
    const say = (template: string) => winnerMessage(template, values);
    const text = say(settings.winnerMessage ?? TEXTS[language].message);
    // Without the picture of the battle, or when it cannot be drawn, the message goes alone.
    const thumbnail = battle && (await battles.find(battle.id))?.thumbnail;
    const background = thumbnail ? await download(thumbnail) : null;
    const picture = background && await drawWinnerPicture({
      battle: background, avatar: finalist.avatarUrl ? await download(finalist.avatarUrl) : null,
      name: finalist.name, heading: TEXTS[language].heading, prize, logo: path.join(getPanelDir(), 'logo.png'),
    }).catch((error: unknown) => {
      logger.warn(`Could not draw the winner of a giveaway: ${error instanceof Error ? error.message : 'unknown error'}`);
      return null;
    });
    // With an empty message and no picture there would be nothing to post: RungeBot's says it.
    await (picture ? postDiscordPicture(webhook, text, picture, 'winner.png') : postDiscordMessage(webhook, text || say(TEXTS[language].message)));
  } catch (error) {
    logger.error('Could not announce the winner in Discord:', error instanceof Error ? error.message : error);
  }
};
