import { describe, expect, it } from 'vitest';
import { channelSettingsSchema, COMMAND_ROLES, EVENTSUB_EVENT_KEYS } from '@runge-bot/contracts/channels';
import { DEFAULT_CHANNEL_SETTINGS } from '@runge-bot/core/domain/settings';
import { UserRole } from '@runge-bot/core/actions/userRoles';
import { POWER_UP_CLAIM_EVENT_KEY, TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE } from '@runge-bot/core/configuration/chatEvents';

// The contracts cannot import the core, so they repeat these lists: they must not drift apart.
describe('panel contracts', () => {
  it('lists every Twitch event key the bot runs', () => {
    expect([...EVENTSUB_EVENT_KEYS].sort()).toEqual(
      [...Object.values(TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE), POWER_UP_CLAIM_EVENT_KEY].sort(),
    );
  });

  it('lists every role a command can let in', () => {
    // The broadcaster always can, so a command never lists it.
    expect([...COMMAND_ROLES].sort()).toEqual(Object.values(UserRole).filter((role) => role !== UserRole.BROADCASTER).sort());
  });

  it('describes every channel setting with its type', () => {
    expect(Object.keys(channelSettingsSchema.shape).sort()).toEqual(Object.keys(DEFAULT_CHANNEL_SETTINGS).sort());
    expect(channelSettingsSchema.parse(DEFAULT_CHANNEL_SETTINGS)).toEqual(DEFAULT_CHANNEL_SETTINGS);
  });
});
