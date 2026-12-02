import fs from 'fs';
import path from 'path';
import logger from '../../utils/logger';
import {
  CHAT_COMMAND_DEFAULT_RESULT_FIELD,
  normalizeChatCommandDefaultLookup,
  sanitizeChatCommandDefaultText,
} from '../chatCommands';
import { sanitizeTags, sanitizeTitle } from '../../services/twitch/channel';
import { all, run } from './database';

type GameDefaultSeed = {
  key: string;
  title: string;
  gameId: string;
  tags: string[];
};

const loadGameDefaults = (): GameDefaultSeed[] => {
  const seedPath = path.resolve(__dirname, '../../../data/game-defaults.json');
  const parsed: unknown = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
  if (!Array.isArray(parsed)) throw new Error('Game default seed file must contain an array.');

  const games = parsed.map((entry: unknown): GameDefaultSeed => {
    if (!entry || typeof entry !== 'object') throw new Error('Invalid game default in seed file.');
    const game = entry as Partial<GameDefaultSeed>;
    if (
      typeof game.key !== 'string'
      || !game.key.trim()
      || typeof game.title !== 'string'
      || !game.title.trim()
      || typeof game.gameId !== 'string'
      || !/^\d{1,20}$/.test(game.gameId.trim())
      || !Array.isArray(game.tags)
      || game.tags.some((tag) => typeof tag !== 'string' || !tag.trim())
    ) {
      throw new Error('Game defaults require a key, title, Twitch game ID, and non-empty string tags.');
    }
    if (game.gameId.trim() === '0') {
      throw new Error('Replace the placeholder GTA VI game ID in data/game-defaults.json before seeding.');
    }
    return {
      key: game.key.trim(),
      title: game.title.trim(),
      gameId: game.gameId.trim(),
      tags: game.tags.map((tag) => tag.trim()),
    };
  });

  const keys = games.map(({ key }) => normalizeChatCommandDefaultLookup(key));
  if (new Set(keys).size !== keys.length) {
    throw new Error('Game default keys must be unique after normalization.');
  }

  const lookups = new Map<string, string>();
  for (const game of games) {
    const gameValues = JSON.stringify({
      title: sanitizeTitle(game.title),
      gameId: game.gameId,
      tags: sanitizeTags(game.tags),
    });
    for (const lookup of [game.key, game.title].map(normalizeChatCommandDefaultLookup)) {
      const existingValues = lookups.get(lookup);
      if (existingValues !== undefined && existingValues !== gameValues) {
        throw new Error('Game default lookups must not resolve to different games.');
      }
      lookups.set(lookup, gameValues);
    }
  }
  return games;
};

const getSharedCommandId = (
  aliases: Array<{ alias: string; chat_command_value_id: number }>,
  commandAliases: string[],
): number | undefined => {
  const commandIds = new Set(
    aliases
      .filter(({ alias }) => commandAliases.includes(alias))
      .map(({ chat_command_value_id }) => chat_command_value_id),
  );
  if (commandIds.size > 1) {
    logger.warn(`Skipping conflicting game default aliases: ${commandAliases.join(', ')}`);
    return undefined;
  }
  return commandIds.values().next().value;
};

export const seedGameDefaultsForOwner = async (userId: number, force = false): Promise<void> => {
  const aliases = await all<{ alias: string; chat_command_value_id: number }>(`
    SELECT alias, chat_command_value_id
    FROM chat_command_alias
    WHERE user_id = ? AND alias IN ('categoria', 'game', 'gameid')
  `, [userId]);
  const categoryCommandId = getSharedCommandId(aliases, ['categoria', 'game']);
  const gameIdCommandId = getSharedCommandId(aliases, ['gameid']);
  if (!categoryCommandId && !gameIdCommandId) return;

  for (const game of loadGameDefaults()) {
    const lookupValues = new Set([
      normalizeChatCommandDefaultLookup(game.key),
      normalizeChatCommandDefaultLookup(game.title),
    ]);
    const categoryValues = {
      game_id: sanitizeChatCommandDefaultText(game.gameId),
      title: sanitizeTitle(game.title),
      tags: sanitizeTags(game.tags),
    };

    for (const lookupValue of lookupValues) {
      if (!lookupValue) continue;
      if (categoryCommandId) {
        await run(`
        INSERT ${force ? 'OR REPLACE' : 'OR IGNORE'} INTO chat_command_default_value
            (chat_command_value_id, lookup_value, target_field, values_json)
          VALUES (?, ?, 'game_id', ?)
        `, [categoryCommandId, lookupValue, JSON.stringify(categoryValues)]);
      }
      if (gameIdCommandId) {
        await run(`
        INSERT ${force ? 'OR REPLACE' : 'OR IGNORE'} INTO chat_command_default_value
            (chat_command_value_id, lookup_value, target_field, values_json)
          VALUES (?, ?, ?, ?)
        `, [
          gameIdCommandId,
          lookupValue,
          CHAT_COMMAND_DEFAULT_RESULT_FIELD,
          JSON.stringify({
            [CHAT_COMMAND_DEFAULT_RESULT_FIELD]: sanitizeChatCommandDefaultText(game.gameId),
          }),
        ]);
      }
    }
  }
};
