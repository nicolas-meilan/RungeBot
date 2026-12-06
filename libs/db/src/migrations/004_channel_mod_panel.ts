import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// Whether the moderators of a channel may use the panel (the API). NULL means the default (no),
// like the other settings.
export const channelModPanelMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.alterTable('chat_channel_settings')
      .addColumn('allow_mod_panel', 'integer', (column) => column.check(sql`allow_mod_panel IN (0, 1)`))
      .execute();
  },
};
