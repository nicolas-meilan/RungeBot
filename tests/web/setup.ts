import { cleanup, configure } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';
import i18n from '../../apps/web/src/i18n';
import { network, SESSION } from './helpers';

// What Radix's select needs and happy-dom lacks: pointer capture and scrolling an option into view.
Object.assign(Element.prototype, {
  hasPointerCapture: () => false,
  setPointerCapture: () => undefined,
  releasePointerCapture: () => undefined,
  scrollIntoView: () => undefined,
});

// The first test that opens a lazy part of the panel (the template editor) loads it then: on a busy machine that takes
// longer than the second Testing Library waits for by default.
configure({ asyncUtilTimeout: 5000 });

beforeAll(() => network.listen({ onUnhandledFrame: 'error' }));
// Every test starts in English, with no language saved.
beforeEach(async () => {
  localStorage.clear();
  await i18n.changeLanguage('en');
  // The mocked channels are new ones: without this the home page opens its first-run pack over whatever a test looks at.
  for (const { id } of SESSION.channels) localStorage.setItem(`runge_bot_starter_pack_prompted:${id}`, '1');
});
afterEach(() => {
  // Vitest runs without globals, so Testing Library cannot unmount on its own.
  cleanup();
  network.resetHandlers();
});
afterAll(() => network.close());
