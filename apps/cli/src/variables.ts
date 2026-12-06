import { openDatabase } from '@twitch-bot/db';
import { normalizeTwitchUsername } from '@twitch-bot/core/utils/twitchUsername';
import { migrateDatabase } from '@twitch-bot/db/migrate';
import { createRepositories } from '@twitch-bot/db/repositories';
import { createServices } from '@twitch-bot/core/useCases/index';

const USAGE = [
  'Usage:',
  '  yarn variable:set <twitch-username> <NAME> <value>',
  '  yarn variable:remove <twitch-username> <NAME>',
  '  yarn variable:list <twitch-username>',
].join('\n');

const manageVariables = async () => {
  const [action, usernameArgument, nameArgument, ...valueParts] = process.argv.slice(2);
  const username = normalizeTwitchUsername(usernameArgument || '');
  if (!username || !['set', 'remove', 'list'].includes(action)) throw new Error(USAGE);
  if (action !== 'list' && !nameArgument) throw new Error(USAGE);
  if (action !== 'set' && valueParts.length > 0) throw new Error(USAGE);

  const db = await openDatabase();
  try {
    await migrateDatabase(db);
    const { channels, variables } = createServices(createRepositories(db));
    const user = await channels.findAccount(username);
    if (!user) throw new Error(`User "${username}" is not in the database. Start the bot or import data for it first.`);

    if (action === 'set') {
      const name = await variables.setVariable(user.id, nameArgument, valueParts.join(' '));
      console.log(`Variable ${name} saved for ${username}. Use it in command requests as {${name}}.`);
    } else if (action === 'remove') {
      const removed = await variables.removeVariable(user.id, nameArgument);
      console.log(removed ? `Variable removed for ${username}.` : `${username} has no such variable.`);
    } else {
      const names = await variables.listVariableNames(user.id);
      console.log(names.length ? names.join('\n') : `${username} has no variables.`);
    }
  } finally {
    await db.close();
  }
};

manageVariables().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
