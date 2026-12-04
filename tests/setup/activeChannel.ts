import { setBroadcasterUsername } from '../../src/config/activeChannel';

export const TEST_BROADCASTER = 'streamer';

/**
 * Sets the broadcaster that the code under test serves, as start.ts would from the command line.
 * globalMocks.ts keeps src/config/activeChannel across vi.resetModules(), so this value survives module resets.
 */
export const setTestBroadcaster = (username: string = TEST_BROADCASTER): void => {
  setBroadcasterUsername(username);
};
