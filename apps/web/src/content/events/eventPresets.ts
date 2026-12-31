import type { DocsLanguage as Language } from '../../docs/model';

/*
 * Ready-made actions for the common Twitch events: what the bot says in the chat. The panel offers them
 * when a channel starts and among the ideas of its home; a test runs each one in the engine.
 */

export const EVENT_PRESET_KEYS = [
  'onfollow', 'onsub', 'onresub', 'ongift', 'onbits', 'onraid', 'onstreamonline', 'onstreamoffline', 'onchannelupdate',
] as const;
export type EventPresetKey = typeof EVENT_PRESET_KEYS[number];

const ACTIONS: Record<Language, Record<EventPresetKey, string>> = {
  es: {
    onfollow: '¡Gracias por el follow, {DATA.user_name}! 💜',
    // Twitch also sends a subscription for each gifted one: the gift has its own thanks.
    onsub: '{if=({DATA.is_gift} == true /  / ¡Gracias por suscribirte, {DATA.user_name}! 🎉)}',
    onresub: '¡Gracias por renovar tu sub, {DATA.user_name}! 🎉 Ya van {DATA.cumulative_months} meses 💜',
    ongift: '{if=({DATA.is_anonymous} == true / ¡Gracias a quien regaló {DATA.total} suscripciones en anónimo! 🎁 / ¡Gracias, {DATA.user_name}, por regalar {DATA.total} suscripciones! 🎁)}',
    onbits: '{if=({DATA.is_anonymous} == true / ¡Gracias por los {DATA.bits} bits! 💎 / ¡Gracias por los {DATA.bits} bits, {DATA.user_name}! 💎)}',
    onraid: '¡Gracias por la raid, {DATA.from_broadcaster_user_name}! 🚀 Llegan {DATA.viewers} personas. Su canal: twitch.tv/{DATA.from_broadcaster_user_login}',
    onstreamonline: '🔴 ¡Arrancó el stream! Bienvenidos 💜',
    onstreamoffline: '¡Gracias por acompañar el stream de hoy! Nos vemos en el próximo 💜',
    onchannelupdate: '📺 Ahora: {DATA.title} ({DATA.category_name})',
  },
  en: {
    onfollow: 'Thanks for the follow, {DATA.user_name}! 💜',
    // Twitch also sends a subscription for each gifted one: the gift has its own thanks.
    onsub: '{if=({DATA.is_gift} == true /  / Thanks for subscribing, {DATA.user_name}! 🎉)}',
    onresub: 'Thanks for resubscribing, {DATA.user_name}! 🎉 {DATA.cumulative_months} months and counting 💜',
    ongift: '{if=({DATA.is_anonymous} == true / Thanks to the anonymous gifter of {DATA.total} subs! 🎁 / Thanks, {DATA.user_name}, for gifting {DATA.total} subs! 🎁)}',
    onbits: '{if=({DATA.is_anonymous} == true / Thanks for the {DATA.bits} bits! 💎 / Thanks for the {DATA.bits} bits, {DATA.user_name}! 💎)}',
    onraid: 'Thanks for the raid, {DATA.from_broadcaster_user_name}! 🚀 {DATA.viewers} people are coming in. Their channel: twitch.tv/{DATA.from_broadcaster_user_login}',
    onstreamonline: '🔴 The stream is live! Welcome 💜',
    onstreamoffline: 'Thanks for hanging out today! See you next stream 💜',
    onchannelupdate: '📺 Now: {DATA.title} ({DATA.category_name})',
  },
};

/** What the bot says in the chat for the event, in the language of its messages. */
export const eventPresetAction = (language: Language, key: EventPresetKey): string => ACTIONS[language][key];
