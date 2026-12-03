import dotenv from 'dotenv';
dotenv.config();

import db from '../db';
import { closeDatabase } from './dataTransferScript';
import { normalizeTwitchUsername } from '../utils/twitchUsername';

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

  try {
    const { initializeDatabase } = await import('../db/schema');
    const { getUserByUsername } = await import('../db/users');
    const { getUserVariableNames, removeUserVariable, setUserVariable } = await import('../db/userVariables');
    await initializeDatabase();
    const user = await getUserByUsername(username);
    if (!user) throw new Error(`User "${username}" is not in the database. Start the bot or import data for it first.`);

    if (action === 'set') {
      const name = await setUserVariable(user.id, nameArgument, valueParts.join(' '));
      console.log(`Variable ${name} saved for ${username}. Use it in command requests as {${name}}.`);
    } else if (action === 'remove') {
      const removed = await removeUserVariable(user.id, nameArgument);
      console.log(removed ? `Variable removed for ${username}.` : `${username} has no such variable.`);
    } else {
      const names = await getUserVariableNames(user.id);
      console.log(names.length ? names.join('\n') : `${username} has no variables.`);
    }
  } finally {
    await closeDatabase(db);
  }
};

manageVariables().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
