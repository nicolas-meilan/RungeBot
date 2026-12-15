import { afterEach, beforeEach, describe, it, vi } from 'vitest';
import { RECIPES } from '../../../apps/web/src/docs/recipes';
import type { DocsLanguage } from '../../../apps/web/src/docs/model';
import { bootApp, createTestChannel } from '../../helpers/app';
import { createFakeChat } from '../../helpers/chat';
import { applySteps, mockApis, playTurns } from '../../helpers/docs';
import { useMockNetwork } from '../../helpers/network';

// Every recipe of the documentation, set up as the panel would, answers exactly what the page shows.

const network = useMockNetwork();

beforeEach(async () => {
  await bootApp();
});

afterEach(() => {
  vi.useRealTimers();
});

const LANGUAGES: DocsLanguage[] = ['es', 'en'];

describe.each(RECIPES.flatMap((recipe) => LANGUAGES.map((language) => ({ recipe, language }))))(
  'recipe $recipe.id ($language)',
  ({ recipe, language }) => {
    it('works as the documentation shows', async () => {
      const content = recipe.content[language];
      const apis = mockApis(network, content.api ?? recipe.api);
      if (content.conversation.some((turn) => turn.kind === 'wait')) vi.useFakeTimers({ toFake: ['setTimeout'] });
      const chat = createFakeChat();
      const channel = createTestChannel({ stream: { isOnline: recipe.online ?? false } });
      await applySteps(content.steps);
      await playTurns(content.conversation, { chat, channel });
      apis.expectAllCalled();
    });
  },
);
