import { openDatabase } from '@twitch-bot/db';
import { migrateDatabase } from '@twitch-bot/db/migrate';
import { createRepositories } from '@twitch-bot/db/repositories';
import { CHANNEL_SETTING_KEYS } from '@twitch-bot/core/domain/settings';
import { createServices } from '@twitch-bot/core/useCases/index';
import { normalizeTwitchUsername } from '@twitch-bot/core/utils/twitchUsername';

const RESET_FLAG = '--reset';
const USAGE = [
  'Usage:',
  '  yarn channel:config <broadcaster>                     list the settings of the channel',
  '  yarn channel:config <broadcaster> <setting> <value>   change a setting',
  `  yarn channel:config <broadcaster> <setting> ${RESET_FLAG}   put a setting back to its default`,
  `Settings: ${CHANNEL_SETTING_KEYS.join(', ')}.`,
  'The running bot applies changes after a restart.',
].join('\n');

const formatValue = (value: unknown): string => (value === '' ? '(empty)' : String(value));

/** Lists or changes the settings of a channel (the AI server, its model, memory, and trigger, ...). */
const channelConfig = async () => {
  const [usernameArgument, key, ...valueParts] = process.argv.slice(2);
  const username = normalizeTwitchUsername(usernameArgument || '');
  if (!username || (key !== undefined && valueParts.length === 0)) throw new Error(USAGE);
  const reset = valueParts.length === 1 && valueParts[0] === RESET_FLAG;

  const db = await openDatabase();
  try {
    await migrateDatabase(db);
    const repos = createRepositories(db);
    const { channels, channelSettings } = createServices(repos);
    const user = await channels.findAccount(username);
    if (!user || !await channels.getOverlayToken(user.id)) throw new Error(`${username} has no channel: add it with yarn channel:add.`);
    await repos.channelSettings.refreshChannelSettings();

    if (key === undefined) {
      const settings = channelSettings.getSettings(user.id);
      const stored = channelSettings.getStoredSettings(user.id);
      for (const name of CHANNEL_SETTING_KEYS) {
        console.log(`${name} = ${formatValue(settings[name])}${name in stored ? '' : ' (default)'}`);
      }
    } else if (reset) {
      const name = await channelSettings.resetSetting(user.id, key);
      console.log(`${name} of ${username} is back to its default. Restart the bot to apply it.`);
    } else {
      const { key: name, value } = await channelSettings.setSetting(user.id, key, valueParts.join(' '));
      console.log(`${name} of ${username} set to ${formatValue(value)}. Restart the bot to apply it.`);
    }
  } finally {
    await db.close();
  }
};

channelConfig().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
