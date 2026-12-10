import { POWER_UP_CLAIM_EVENT_KEY, TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE, type ChatEventSourceType } from '../configuration/chatEvents';
import type { ChannelContext } from '../domain/channel';
import type { OverlayTriggerRef } from '../domain/overlay';
import { isBuiltinChatCommandAlias } from '../useCases/commands';

const POWER_UP_EVENT_KEY = TWITCH_EVENT_KEY_BY_SUBSCRIPTION_TYPE['channel.channel_points_custom_reward_redemption.add'];

/** The trigger of a command that ran: its stored command (every alias shares it) or a built-in. */
export const commandOverlayTriggers = (channel: Pick<ChannelContext, 'id' | 'repos'>, command: string): OverlayTriggerRef[] => {
  const alias = command.trim().replace(/^!/, '').toLowerCase();
  const stored = channel.repos.chatCommands.getChatCommand(channel.id, alias);
  if (stored) return [{ sourceType: 'command', commandId: stored.id }];
  return isBuiltinChatCommandAlias(alias) ? [{ sourceType: 'builtin', command: alias }] : [];
};

/** The triggers of a Twitch event: a reward also matches the ones of every redemption. */
export const twitchEventOverlayTriggers = (sourceType: ChatEventSourceType, eventKey: string): OverlayTriggerRef[] => (
  sourceType === 'powerup'
    ? [
      { sourceType: 'powerup', eventKey },
      { sourceType: 'eventsub', eventKey: POWER_UP_EVENT_KEY },
      { sourceType: 'eventsub', eventKey: POWER_UP_CLAIM_EVENT_KEY },
    ]
    : [{ sourceType: 'eventsub', eventKey }]
);
