import logger from '../../utils/logger';
import { getCommandPermissionRoleId } from '../commandPermissions';
import { ensureUser } from '../users';
import {
  getConfiguredChatCommandOwner,
  initializeChatCommandRuntime,
  refreshChatCommandCache,
} from '../chatCommands';
import { loadSeedCommands } from './chatCommandData';
import { seedChatCommandDefaultValuesForOwner } from './chatCommandDefaults';
import { seedChatEventsForOwner } from './chatEvents';
import { seedChatListsForOwner } from './chatLists';
import { seedChatTimersForOwner } from './chatTimers';
import { all, run } from './database';

const seedCommandsForOwner = async (userId: number, force: boolean): Promise<void> => {
  for (const command of loadSeedCommands()) {
    const placeholders = command.aliases.map(() => '?').join(', ');
    if (force) {
      await run(`
        DELETE FROM chat_command_alias_exclusion
        WHERE user_id = ? AND alias IN (${placeholders})
      `, [userId, ...command.aliases]);
    }
    const excludedAliases = force ? [] : await all<{ alias: string }>(`
      SELECT alias FROM chat_command_alias_exclusion
      WHERE user_id = ? AND alias IN (${placeholders})
    `, [userId, ...command.aliases]);
    const excluded = new Set(excludedAliases.map(({ alias }) => alias));
    const seedAliases = command.aliases.filter((alias) => !excluded.has(alias));
    if (seedAliases.length === 0) continue;

    const seedPlaceholders = seedAliases.map(() => '?').join(', ');
    const existing = await all<{
      alias: string;
      chat_command_value_id: number;
    }>(`
      SELECT aliases.alias, aliases.chat_command_value_id
      FROM chat_command_alias AS aliases
      WHERE aliases.user_id = ? AND aliases.alias IN (${seedPlaceholders})
    `, [userId, ...seedAliases]);

    const value = typeof command.value === 'string' ? command.value : JSON.stringify(command.value);
    if (existing.length === 0) {
      const { lastID } = await run(
        `INSERT INTO chat_command_value
          (value, description, required_role, required_role_id, is_subcommand)
        VALUES (?, ?, ?, ?, ?)`,
        [
          value,
          command.description,
          command.requiredRole.toLowerCase(),
          getCommandPermissionRoleId(command.requiredRole),
          Number(command.isSubcommand),
        ],
      );
      for (const alias of seedAliases) {
        await run(
          'INSERT INTO chat_command_alias (user_id, alias, chat_command_value_id) VALUES (?, ?, ?)',
          [userId, alias, lastID],
        );
      }
      continue;
    }

    const valueIds = new Set(existing.map(({ chat_command_value_id }) => chat_command_value_id));
    if (valueIds.size !== 1 && !force) {
      logger.warn(`Skipping conflicting seeded command aliases: ${command.aliases.join(', ')}`);
      continue;
    }

    let valueId = existing[0].chat_command_value_id;
    if (force) {
      const roleId = getCommandPermissionRoleId(command.requiredRole);
      const inserted = await run(`
        INSERT INTO chat_command_value
          (value, description, required_role, required_role_id, is_subcommand)
        VALUES (?, ?, ?, ?, ?)
      `, [
        value,
        command.description,
        command.requiredRole.toLowerCase(),
        roleId,
        Number(command.isSubcommand),
      ]);
      valueId = inserted.lastID;
      await run(`
        UPDATE chat_command_alias
        SET chat_command_value_id = ?
        WHERE user_id = ? AND alias IN (${seedPlaceholders})
      `, [valueId, userId, ...seedAliases]);
      const staleValueIds = [...valueIds];
      for (const staleValueId of staleValueIds) {
        await run(`
          DELETE FROM chat_command_value
          WHERE id = ? AND NOT EXISTS (
            SELECT 1 FROM chat_command_alias WHERE chat_command_value_id = ?
          )
        `, [staleValueId, staleValueId]);
      }
    }
    for (const alias of seedAliases) {
      if (!existing.some((entry) => entry.alias === alias)) {
        await run(
          'INSERT INTO chat_command_alias (user_id, alias, chat_command_value_id) VALUES (?, ?, ?)',
          [userId, alias, valueId],
        );
      }
    }
  }
};

export const seedChatCommandDefaults = async (force = false): Promise<void> => {
  if (!force) await initializeChatCommandRuntime();
  const { twitchId, username } = getConfiguredChatCommandOwner();
  const user = await ensureUser(twitchId, username);
  await run('BEGIN IMMEDIATE');
  try {
    await seedCommandsForOwner(user.id, force);
    await seedChatEventsForOwner(user.id, force);
    await seedChatCommandDefaultValuesForOwner(user.id, force);
    await seedChatListsForOwner(user.id, username, force);
    await seedChatTimersForOwner(user.id, force);
    await run('COMMIT');
  } catch (error) {
    await run('ROLLBACK');
    throw error;
  }
  if (force) await initializeChatCommandRuntime();
  await refreshChatCommandCache();
};
