import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Giveaway } from '@runge-bot/core/domain/giveaway';
import { describeGiveawayPhase } from '@runge-bot/core/services/giveaways/giveawayChat';
import { en } from '../../../apps/web/src/i18n/en';
import { es } from '../../../apps/web/src/i18n/es';

/** The landing's texts are read as source: they import the panel's about info through an alias only Astro knows. */
const texts = (language: 'en' | 'es') => readFileSync(path.resolve(process.cwd(), `apps/landing/src/i18n/${language}.ts`), 'utf8');

const GIVEAWAY = { allowedRoles: ['BASIC'], crySeconds: 45, battle: {}, finalist: null, fallen: null };

describe('the giveaway the home shows', () => {
  it.each([['en', en, 'join'], ['es', es, 'participar']] as const)('has the words of the panel and the bot in %s', (language, { giveaways }, command) => {
    const landing = texts(language);
    const says = (phase: Giveaway['phase']) => describeGiveawayPhase({ ...GIVEAWAY, phase, language, command, prize: giveaways.prizePlaceholder } as unknown as Giveaway);
    expect(landing).toContain(`page: '${giveaways.title}',`);
    expect(landing).toContain(`prizeLabel: '${giveaways.prize}',`);
    expect(landing).toContain(`prize: '${giveaways.prizePlaceholder}',`);
    expect(landing).toContain(`commandLabel: '${giveaways.command}',`);
    expect(landing).toContain(`command: '!${command}',`);
    expect(landing).toContain(`cry: '${giveaways.cry}',`);
    expect(landing).toContain(`cryHint: '${giveaways.cryHint}',`);
    expect(landing).toContain(`open: '${giveaways.open}',`);
    expect(landing).toContain(`opened: '${says('open')}',`);
    expect(landing).toContain(`fight: '${says('fight')}',`);
  });
});
