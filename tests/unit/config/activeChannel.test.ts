import { describe, expect, it } from 'vitest';
import { getBroadcasterUsername, setBroadcasterUsername } from '../../../src/config/activeChannel';

describe('activeChannel', () => {
  it('starts every test with the test broadcaster', () => {
    expect(getBroadcasterUsername()).toBe('streamer');
  });

  it('normalizes the username it is given', () => {
    expect(setBroadcasterUsername('  @Other_Streamer ')).toBe('other_streamer');
    expect(getBroadcasterUsername()).toBe('other_streamer');
  });

  it.each(['', 'not valid!', '@'])('rejects %j and keeps the previous broadcaster', (username) => {
    expect(() => setBroadcasterUsername(username)).toThrow(`"${username}" is not a valid Twitch username.`);
    expect(getBroadcasterUsername()).toBe('streamer');
  });
});
