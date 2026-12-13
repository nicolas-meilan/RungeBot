import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

/** Each role now stands for itself only. */
const ROLE_DESCRIPTIONS: Record<string, string> = {
  basic: 'todos',
  subscriptor: 'suscriptores',
  vip: 'vips',
  mod: 'moderadores',
  bot: 'bot',
  broadcaster: 'broadcaster',
};

/**
 * A command lists the roles that can run it, each on its own (a moderator who is not a subscriber does not run
 * a subscriber command), instead of one required role that chat_permission_access also opened to the roles
 * above it. Each command keeps its role alone (a moderator command is for moderators, not for the bot or
 * anyone else), and a broadcaster command gets none, since the broadcaster always can. The access table goes,
 * and the role descriptions stop saying "or higher".
 */
export const commandAllowedRolesMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await sql.raw(`CREATE TABLE chat_command_role (
      chat_command_value_id INTEGER NOT NULL,
      role_id INTEGER NOT NULL,
      PRIMARY KEY (chat_command_value_id, role_id),
      FOREIGN KEY (chat_command_value_id) REFERENCES chat_command_value(id) ON DELETE CASCADE,
      FOREIGN KEY (role_id) REFERENCES chat_permission_role(id) ON DELETE CASCADE
    )`).execute(db);
    await sql.raw(`INSERT INTO chat_command_role (chat_command_value_id, role_id)
      SELECT command_values.id, command_values.required_role_id
      FROM chat_command_value AS command_values
      JOIN chat_permission_role AS roles ON roles.id = command_values.required_role_id
      WHERE roles.role_key <> 'broadcaster'`).execute(db);

    await sql.raw(`CREATE TABLE chat_command_value_new (
      id INTEGER PRIMARY KEY,
      value TEXT NOT NULL,
      description TEXT NOT NULL,
      is_subcommand INTEGER NOT NULL DEFAULT 0
    )`).execute(db);
    await sql.raw(`INSERT INTO chat_command_value_new (id, value, description, is_subcommand)
      SELECT id, value, description, is_subcommand FROM chat_command_value`).execute(db);
    await sql.raw('DROP TABLE chat_command_value').execute(db);
    await sql.raw('ALTER TABLE chat_command_value_new RENAME TO chat_command_value').execute(db);

    await sql.raw('DROP TABLE chat_permission_access').execute(db);
    for (const [role, description] of Object.entries(ROLE_DESCRIPTIONS)) {
      await sql`UPDATE chat_permission_role SET description = ${description} WHERE role_key = ${role}`.execute(db);
    }
  },
};
