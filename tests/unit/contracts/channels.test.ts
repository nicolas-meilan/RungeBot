import { describe, expect, it } from 'vitest';
import { COMMAND_ROLES, EVENTSUB_EVENT_KEYS } from '@twitch-bot/contracts/channels';
import { UserRole } from '@twitch-bot/core/actions/userRoles';
import { POWER_UP_CLAIM_EVENT_KEY, TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE } from '@twitch-bot/core/configuration/chatEvents';

// The contracts cannot import the core, so they repeat these lists: they must not drift apart.
describe('panel contracts', () => {
  it('lists every Twitch event key the bot runs', () => {
    expect([...EVENTSUB_EVENT_KEYS].sort()).toEqual(
      [...Object.values(TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE), POWER_UP_CLAIM_EVENT_KEY].sort(),
    );
  });

  it('lists every role a command can require', () => {
    expect([...COMMAND_ROLES].sort()).toEqual(Object.values(UserRole).sort());
  });
});
