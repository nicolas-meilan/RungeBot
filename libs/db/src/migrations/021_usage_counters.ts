import { sql, type Kysely } from 'kysely';
import type { Migration } from 'kysely/migration';

// Anonymous usage counters of each channel (commands run, Twitch events, overlay alerts, hours live), kept between
// restarts until the daily heartbeat sends them and clears them, and when the installation last sent one. Only
// counts: never names, texts, or anything of the chat. They go with the channel.
export const usageCountersMigration: Migration = {
  up: async (db: Kysely<any>) => {
    await db.schema.createTable('telemetry_counter')
      .addColumn('user_id', 'integer', (column) => column.notNull().references('user.id').onDelete('cascade'))
      .addColumn('name', 'text', (column) => column.notNull().check(sql`name <> ''`))
      .addColumn('count', 'integer', (column) => column.notNull().check(sql`count >= 0`))
      .addPrimaryKeyConstraint('telemetry_counter_pk', ['user_id', 'name'])
      .execute();
    await db.schema.alterTable('installation').addColumn('last_heartbeat_at', 'integer').execute();
  },
};
