import { afterEach, beforeEach, describe, it, vi } from 'vitest';
import { allExamples } from '../../../apps/web/src/docs/pages';
import { bootApp, createTestChannel } from '../../helpers/app';
import { createFakeChat } from '../../helpers/chat';
import { applySteps, mockApis, playTurns } from '../../helpers/docs';
import { useMockNetwork } from '../../helpers/network';

// Every example of the documentation's pages answers exactly what the page shows.

const network = useMockNetwork();

beforeEach(async () => {
  await bootApp();
});

afterEach(() => {
  vi.useRealTimers();
});

describe.each(allExamples())('$language/$page example $index', ({ example }) => {
  it('works as the page shows', async () => {
    const apis = mockApis(network, example.api);
    if (example.conversation.some((turn) => turn.kind === 'wait')) vi.useFakeTimers({ toFake: ['setTimeout'] });
    const chat = createFakeChat();
    const channel = createTestChannel({ stream: { isOnline: example.online ?? false } });
    await applySteps(example.steps ?? []);
    await playTurns(example.conversation, { chat, channel });
    apis.expectAllCalled();
  });
});
