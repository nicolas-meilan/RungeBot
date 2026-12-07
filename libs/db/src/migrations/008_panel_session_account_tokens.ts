import type { Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// The panel login is the broadcaster login now: its tokens are the account's (oauth_tokens), and a
// session reads the moderated channels with them. Sessions no longer keep a refresh token of their
// own, which the public Twitch app would not allow (its refresh tokens work once).
export const panelSessionAccountTokensMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.alterTable('panel_session').dropColumn('refresh_token').execute();
  },
};
