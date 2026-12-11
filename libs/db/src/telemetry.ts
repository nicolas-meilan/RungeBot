import type { TelemetryRepository } from '@runge-bot/core/domain/ports';
import type { Database } from './database';

export const createTelemetryRepository = (db: Database): TelemetryRepository => {
  const { kysely } = db;

  const getInstallationId = async (): Promise<string> => {
    const row = await kysely.selectFrom('installation').select('telemetry_id').where('id', '=', 1).executeTakeFirst();
    if (!row) throw new Error('The installation row is missing: the database was not migrated.');
    return row.telemetry_id;
  };

  const hasAcceptedTerms = async (): Promise<boolean> => !!(
    await kysely.selectFrom('user').select('id').where('terms_accepted_version', 'is not', null).limit(1).executeTakeFirst()
  );

  const getAccountNames = async (): Promise<string[]> => (
    await kysely.selectFrom('user').select(['twitch_username', 'username']).execute()
  ).flatMap(({ twitch_username: login, username }) => [login, username]);

  return { getInstallationId, hasAcceptedTerms, getAccountNames };
};
