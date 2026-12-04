import { describe, expect, it } from 'vitest';
import { toChannelLogin, toChatMessage, toChatUser } from '../../../src/services/twitch/chatMapper';
import { toTwitchEvent } from '../../../src/services/twitch/eventSubMapper';

describe('toChatUser', () => {
  it('maps the identity of the tmi tags', () => {
    expect(toChatUser({ 'user-id': '7', username: 'Ana', 'display-name': 'AnA' })).toEqual({
      id: '7',
      username: 'ana',
      displayName: 'AnA',
      isBroadcaster: false,
      isMod: false,
      isVip: false,
      isSubscriber: false,
    });
    expect(toChatUser({})).toMatchObject({ id: '', username: '', displayName: '' });
    expect(toChatUser({ username: 'beto' }).displayName).toBe('beto');
  });

  it('turns the badges and the mod and subscriber tags into flags', () => {
    expect(toChatUser({ badges: { broadcaster: '1' } }).isBroadcaster).toBe(true);
    expect(toChatUser({ badges: { moderator: '1' } }).isMod).toBe(true);
    expect(toChatUser({ mod: true }).isMod).toBe(true);
    expect(toChatUser({ badges: { vip: '1' } }).isVip).toBe(true);
    expect(toChatUser({ badges: { subscriber: '12' } }).isSubscriber).toBe(true);
    expect(toChatUser({ subscriber: true }).isSubscriber).toBe(true);
    expect(toChatUser({ badges: { premium: '1' } })).toMatchObject({
      isBroadcaster: false, isMod: false, isVip: false, isSubscriber: false,
    });
  });

  it('treats founders as subscribers', () => {
    expect(toChatUser({ subscriber: true, badges: { founder: '0' } }).isSubscriber).toBe(true);
    expect(toChatUser({ badges: { founder: '0' } }).isSubscriber).toBe(true);
  });
});

describe('toChatMessage', () => {
  it('normalizes the channel and keeps the text and the self flag', () => {
    expect(toChatMessage('#Streamer', { username: 'ana' }, ' hola ', true)).toMatchObject({
      channel: 'streamer',
      text: ' hola ',
      self: true,
      user: { username: 'ana' },
    });
    expect(toChannelLogin(' streamer ')).toBe('streamer');
  });
});

describe('toTwitchEvent', () => {
  it('normalizes the type and keeps the payload and the message id', () => {
    expect(toTwitchEvent(' Channel.Follow ', { user_name: 'Ana' }, 'm1')).toEqual({
      type: 'channel.follow',
      messageId: 'm1',
      username: 'Ana',
      message: '',
      rewardTitle: '',
      data: { user_name: 'Ana' },
    });
  });

  it('takes the username from the user, the raider, or the broadcaster', () => {
    expect(toTwitchEvent('channel.raid', { from_broadcaster_user_name: 'Raider' }).username).toBe('Raider');
    expect(toTwitchEvent('channel.update', { broadcaster_user_name: 'Streamer' }).username).toBe('Streamer');
    expect(toTwitchEvent('channel.cheer', { user_name: 'Ana', broadcaster_user_name: 'Streamer' }).username).toBe('Ana');
  });

  it('takes the message from the redemption input or the cheer message', () => {
    expect(toTwitchEvent('channel.cheer', { message: 'Cheer100 hola' }).message).toBe('Cheer100 hola');
    expect(toTwitchEvent('x', { user_input: 'texto', message: 'otro' }).message).toBe('texto');
    expect(toTwitchEvent('channel.subscription.message', { message: { text: 'hola' } }).message).toBe('');
  });

  it('reads the reward title of a redemption', () => {
    const event = toTwitchEvent('channel.channel_points_custom_reward_redemption.add', { reward: { title: ' Agua ' } });
    expect(event.rewardTitle).toBe(' Agua ');
    expect(toTwitchEvent('channel.channel_points_custom_reward_redemption.add', { reward: 'x' }).rewardTitle).toBe('');
  });

  it('treats missing types and non-object payloads as empty', () => {
    expect(toTwitchEvent(undefined, 'not an object')).toEqual({
      type: '', username: '', message: '', rewardTitle: '', data: {},
    });
    expect(toTwitchEvent('stream.online', [1, 2]).data).toEqual({});
  });
});
