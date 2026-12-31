import { beforeEach, describe, expect, it } from 'vitest';
import type { ChannelContext } from '@runge-bot/core/domain/channel';
import { toTwitchEvent } from '@runge-bot/twitch/eventSubMapper';
import { EVENT_PRESET_KEYS, eventPresetAction, type EventPresetKey } from '../../../apps/web/src/content/events/eventPresets';
import { PREVIEW_EVENTS, PREVIEW_SAMPLE, previewThanks } from '../../../apps/web/src/channel/previewSamples';
import { bootApp, createTestChannel, getBootedServices, OWNER_USER_ID } from '../../helpers/app';
import { createFakeChat, type FakeChat } from '../../helpers/chat';

// Every event preset of the panel, saved as the panel does and run with what Twitch sends.

type EventActions = typeof import('@runge-bot/core/actions/eventActions');
let executeTwitchEvent: EventActions['default'];
let chat: FakeChat;
let channel: ChannelContext;

const SUBSCRIPTION_TYPES: Record<EventPresetKey, string> = {
  onfollow: 'channel.follow',
  onsub: 'channel.subscribe',
  onresub: 'channel.subscription.message',
  ongift: 'channel.subscription.gift',
  onbits: 'channel.cheer',
  onraid: 'channel.raid',
  onstreamonline: 'stream.online',
  onstreamoffline: 'stream.offline',
  onchannelupdate: 'channel.update',
};

/** What Twitch sends, and what the bot answers in each language. */
const CASES: Record<EventPresetKey, Array<{ event: Record<string, unknown>; es: string | null; en: string | null }>> = {
  onfollow: [{ event: { user_name: 'Ana' }, es: '¡Gracias por el follow, Ana! 💜', en: 'Thanks for the follow, Ana! 💜' }],
  onsub: [
    { event: { user_name: 'Ana', tier: '1000', is_gift: false }, es: '¡Gracias por suscribirte, Ana! 🎉', en: 'Thanks for subscribing, Ana! 🎉' },
    // A gifted one: the gift already says thanks.
    { event: { user_name: 'Bea', tier: '1000', is_gift: true }, es: null, en: null },
  ],
  onresub: [{
    event: { user_name: 'Ana', tier: '1000', cumulative_months: 8, message: { text: 'Hola', emotes: null } },
    es: '¡Gracias por renovar tu sub, Ana! 🎉 Ya van 8 meses 💜',
    en: 'Thanks for resubscribing, Ana! 🎉 8 months and counting 💜',
  }],
  ongift: [
    { event: { user_name: 'Ana', total: 5, is_anonymous: false }, es: '¡Gracias, Ana, por regalar 5 suscripciones! 🎁', en: 'Thanks, Ana, for gifting 5 subs! 🎁' },
    { event: { user_name: '', total: 3, is_anonymous: true }, es: '¡Gracias a quien regaló 3 suscripciones en anónimo! 🎁', en: 'Thanks to the anonymous gifter of 3 subs! 🎁' },
  ],
  onbits: [
    { event: { user_name: 'Ana', bits: 100, is_anonymous: false, message: 'Cheer100' }, es: '¡Gracias por los 100 bits, Ana! 💎', en: 'Thanks for the 100 bits, Ana! 💎' },
    { event: { user_name: '', bits: 50, is_anonymous: true, message: 'Cheer50' }, es: '¡Gracias por los 50 bits! 💎', en: 'Thanks for the 50 bits! 💎' },
  ],
  onraid: [{
    event: { from_broadcaster_user_name: 'Raider', from_broadcaster_user_login: 'raider', viewers: 25 },
    es: '¡Gracias por la raid, Raider! 🚀 Llegan 25 personas. Su canal: twitch.tv/raider',
    en: 'Thanks for the raid, Raider! 🚀 25 people are coming in. Their channel: twitch.tv/raider',
  }],
  onstreamonline: [{ event: { type: 'live' }, es: '🔴 ¡Arrancó el stream! Bienvenidos 💜', en: '🔴 The stream is live! Welcome 💜' }],
  onstreamoffline: [{ event: {}, es: '¡Gracias por acompañar el stream de hoy! Nos vemos en el próximo 💜', en: 'Thanks for hanging out today! See you next stream 💜' }],
  onchannelupdate: [{ event: { title: 'Ranked', category_name: 'VALORANT' }, es: '📺 Ahora: Ranked (VALORANT)', en: '📺 Now: Ranked (VALORANT)' }],
};

beforeEach(async () => {
  await bootApp();
  ({ default: executeTwitchEvent } = await import('@runge-bot/core/actions/eventActions'));
  chat = createFakeChat();
  channel = createTestChannel();
});

describe('event presets', () => {
  it('has a case for every preset', () => {
    expect(Object.keys(CASES).sort()).toEqual([...EVENT_PRESET_KEYS].sort());
  });

  for (const language of ['es', 'en'] as const) {
    for (const key of EVENT_PRESET_KEYS) {
      it(`${key} (${language}) saves and says what it should`, async () => {
        await getBootedServices().events.addEvent(OWNER_USER_ID, 'eventsub', key, eventPresetAction(language, key), '');
        for (const { event, ...replies } of CASES[key]) {
          const before = chat.messages().length;
          await executeTwitchEvent({ chat: chat.client, channel, event: toTwitchEvent(SUBSCRIPTION_TYPES[key], event) });
          const reply = replies[language];
          expect(chat.messages().slice(before)).toEqual(reply === null ? [] : [reply]);
        }
      });
    }
  }

  // The first-run pack shows these thanks before anything is saved: they must be what the bot really says.
  for (const language of ['es', 'en'] as const) {
    for (const key of PREVIEW_EVENTS) {
      it(`the first-run preview of ${key} (${language}) is what the bot says`, async () => {
        await getBootedServices().events.addEvent(OWNER_USER_ID, 'eventsub', key, eventPresetAction(language, key), '');
        const sample = { ...PREVIEW_SAMPLE, is_gift: false, is_anonymous: false, total: Number(PREVIEW_SAMPLE.total), bits: Number(PREVIEW_SAMPLE.bits), viewers: Number(PREVIEW_SAMPLE.viewers) };
        await executeTwitchEvent({ chat: chat.client, channel, event: toTwitchEvent(SUBSCRIPTION_TYPES[key], sample) });
        expect(chat.messages()).toEqual([previewThanks(language, key)]);
      });
    }
  }
});
