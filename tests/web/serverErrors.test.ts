import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { ApiError } from '../../apps/web/src/api/apiClient';
import { KNOWN_SERVER_ERRORS } from '../../apps/web/src/api/serverErrors';
import i18n from '../../apps/web/src/i18n';
import { explainError } from '../../apps/web/src/ui/messages';

const sources = (folder: string): string[] => readdirSync(folder, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.ts'))
  .map((file) => readFileSync(join(folder, file), 'utf8'));

/** The texts of the server's errors, with a 1 where each one has a value. */
const serverMessages = ['libs/core/src', 'libs/db/src', 'libs/twitch/src', 'apps/server/src/modules/api'].flatMap(sources).flatMap((source) => (
  [...source.matchAll(/(?:Error|Exception|requireFound|orNotFound|_MESSAGE = )\(?(?:[^'`\n]*, )?(['`])(.*?)\1/g)].map((match) => match[2]!.replace(/\$\{[^}]*\}/g, '1'))
));

afterEach(async () => { await i18n.changeLanguage('en'); });

describe('server errors', () => {
  it.each(KNOWN_SERVER_ERRORS.map(([pattern, key]) => [key, pattern] as const))('%s is still a message of the server', (_key, pattern) => {
    expect(serverMessages.some((message) => pattern.test(message))).toBe(true);
  });

  it('says them in the language of the panel, with their values', async () => {
    await i18n.changeLanguage('es');
    expect(explainError(new ApiError(400, '1 already belongs to a command.'))).toBe('El alias 1 ya pertenece a otro comando.');
    expect(explainError(new ApiError(400, 'The timer minutes must be a whole number between 1 and 1440.'))).toBe('Los minutos tienen que ser un número entero entre 1 y 1440.');
    expect(explainError(new ApiError(404, 'Command !hola not found.'))).toBe('No se encontró !hola. Puede que se haya eliminado.');
    expect(explainError(new ApiError(400, 'Math expression is too long.'))).toBe('Math expression is too long.');
  });

  it('explains that the server does not answer, without the browser\'s text', async () => {
    await i18n.changeLanguage('es');
    expect(explainError(new TypeError('Failed to fetch'))).toBe('No se pudo conectar con el servidor. Revisa que el bot esté corriendo.');
  });
});
