import type { OverlayElementLayout, OverlayTriggerInput } from '@runge-bot/contracts/overlay';
import { ABOUT } from '../../about/aboutInfo';
import type { DocsLanguage as Language } from '../../docs/model';
import { centeredLayout } from './overlayModel';

/*
 * The base alerts: ready-made ones for the most common events. Each is a web page of the public site
 * (apps/alerts/alert, and clipviewer for the clip of a raid) with its message in the URL.
 */

export const BASE_ALERT_EVENTS = ['onfollow', 'onsub', 'onresub', 'ongift', 'onbits', 'onraid'] as const;
export type BaseAlertEvent = typeof BASE_ALERT_EVENTS[number];

/** The tunes of the alert page (its `sound` parameter), as its own script names them. */
export const ALERT_SOUNDS = ['chime', 'party', 'musicbox', 'arcade', 'fanfare'] as const;

/** In every base alert, and in its URL so it is easy to change. */
const BASE_ALERT_SOUND: typeof ALERT_SOUNDS[number] = 'arcade';

const MESSAGES: Record<Language, Record<BaseAlertEvent, string>> = {
  es: {
    onfollow: '💜 ¡Gracias por el follow, {DATA.user_name}! ✨ ¡Qué bueno verte por aquí! 🎮',
    onsub: '⭐ ¡Gracias por suscribirte, {DATA.user_name}! 💜 ¡Eres increíble! 🎉',
    onresub: '⭐ ¡Gracias por renovar tu sub, {DATA.user_name}! 💜 ¡Ya van {DATA.cumulative_months} meses! 🎉',
    ongift: '🎁 ¡Gracias por regalar suscripciones, {DATA.user_name}! 💜 ¡Qué generosidad! 🎉',
    onbits: '💎 ¡Gracias por los {DATA.bits} bits, {DATA.user_name}! 🔥 ¡Qué locura! 💜',
    onraid: '💜 ¡Gracias por la raid, {DATA.from_broadcaster_user_name}! 🚀 ¡Bienvenidos todos! 🫶🎮',
  },
  en: {
    onfollow: '💜 Thanks for the follow, {DATA.user_name}! ✨ Great to see you here! 🎮',
    onsub: '⭐ Thanks for subscribing, {DATA.user_name}! 💜 You are amazing! 🎉',
    onresub: '⭐ Thanks for resubscribing, {DATA.user_name}! 💜 {DATA.cumulative_months} months and counting! 🎉',
    ongift: '🎁 Thanks for gifting subs, {DATA.user_name}! 💜 So generous! 🎉',
    onbits: '💎 Thanks for the {DATA.bits} bits, {DATA.user_name}! 🔥 So awesome! 💜',
    onraid: '💜 Thanks for the raid, {DATA.from_broadcaster_user_name}! 🚀 Welcome, everyone! 🫶🎮',
  },
};

export const baseAlertMessage = (language: Language, event: BaseAlertEvent): string => MESSAGES[language][event];

const ALERT_SECONDS = 8;
/** Clips last up to a minute, and the page needs a moment to load one and say goodbye. */
const CLIP_SECONDS = 70;
/** The server's limit for a web page URL (libs/core/src/useCases/overlay.ts). */
const MAX_URL_LENGTH = 2000;

/** The biggest box with the page's proportions within a share of the canvas, centered: all of a vertical canvas' width. */
export const baseAlertLayout = (width: number, height: number, withClip: boolean): OverlayElementLayout => {
  const vertical = height > width;
  const ratio = withClip ? 4 / 3 : 3;
  const maxWidth = width * (withClip ? (vertical ? 0.9 : 0.8) : (vertical ? 1 : 0.5));
  const maxHeight = height * (withClip ? 0.8 : 1 / 3);
  const boxWidth = Math.min(maxWidth, maxHeight * ratio);
  return centeredLayout(width, height, boxWidth, boxWidth / ratio);
};

/** A message inside the URL: only what would end the parameter or read as something else is encoded, so it stays readable. */
const inQuery = (message: string): string => message.trim().replace(/\s+/g, ' ').replace(/[%&#+]/g, encodeURIComponent);

export const baseAlertUrl = (event: BaseAlertEvent, message: string, withClip: boolean): string => {
  const text = inQuery(message);
  if (event === 'onraid' && withClip) {
    return `${ABOUT.homeUrl}clipviewer/?channel={DATA.from_broadcaster_user_login}&text=${text}&vol=0.2&dur=${CLIP_SECONDS}`;
  }
  // Twitch also sends a subscription for each gifted one: the page skips those.
  const gifted = event === 'onsub' ? '&gifted={DATA.is_gift}' : '';
  return `${ABOUT.homeUrl}alert/?text=${text}&sound=${BASE_ALERT_SOUND}&vol=0.2&dur=${ALERT_SECONDS}${gifted}`;
};

export const isBaseAlertReady = (event: BaseAlertEvent, message: string, withClip: boolean): boolean => (
  message.trim().length > 0 && baseAlertUrl(event, message, withClip).length <= MAX_URL_LENGTH
);

/** The recipe clip-overlay has the same one. Twitch takes some seconds to process a new clip, and the page goes on waiting for it. */
const NEW_CLIP_DELAY_SECONDS = 30;
const NEW_CLIP_SECONDS = 35;

/** The clip that a command has just made, on screen. Silent, because it is of this same stream. */
export const newClipTrigger = ({ commandId, width, height }: { commandId: number; width: number; height: number }): OverlayTriggerInput => ({
  trigger: { sourceType: 'command', commandId },
  enabled: true,
  // So that several clips in a row do not overlap.
  cooldownSeconds: 60,
  // In the queue, the other alerts would wait for the delay too.
  queued: false,
  elements: [{
    type: 'iframe',
    durationSeconds: NEW_CLIP_SECONDS,
    delaySeconds: NEW_CLIP_DELAY_SECONDS,
    config: {
      url: `${ABOUT.homeUrl}clipviewer/?vol=0.0&clip={ENDPOINT_RESPONSE.data.0.id}&fullwidth&dur=${NEW_CLIP_SECONDS}`,
      layout: baseAlertLayout(width, height, true),
    },
  }],
});

/** The trigger to save: it waits for its turn, because every base alert shows in the same place and with sound. */
export const baseAlertTrigger = (
  { event, message, withClip, width, height }: { event: BaseAlertEvent; message: string; withClip: boolean; width: number; height: number },
): OverlayTriggerInput => {
  const clip = event === 'onraid' && withClip;
  return {
    trigger: { sourceType: 'eventsub', eventKey: event },
    enabled: true,
    cooldownSeconds: 0,
    queued: true,
    elements: [{
      type: 'iframe',
      durationSeconds: clip ? CLIP_SECONDS : ALERT_SECONDS,
      delaySeconds: 0,
      config: { url: baseAlertUrl(event, message, clip), layout: baseAlertLayout(width, height, clip) },
    }],
  };
};
