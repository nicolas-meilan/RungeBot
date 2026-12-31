import type { AiHelperReadyMade } from '@runge-bot/contracts/aiHelper';
import { EVENT_PRESET_KEYS, eventPresetAction, type EventPresetKey } from '../content/events/eventPresets';
import { BASE_ALERT_EVENTS, baseAlertMessage, baseAlertTrigger, type BaseAlertEvent } from '../content/overlay/baseAlerts';
import type { DocsLanguage as Language } from '../docs/model';
import { messageLanguage, plain } from './presetMatches';

/*
 * The events and alerts the panel already has for what a message to the AI helper speaks of, found by
 * its words. They go with the message, and the model may use one as it is instead of writing its own.
 */

/** How people speak of each event, in both languages, without accents. */
const EVENT_WORDS: Record<EventPresetKey, RegExp> = {
  onfollow: /\b(?:follow\w*|seguidor\w*|sigue\w*|siga\w*|seguir\w*)\b/,
  onsub: /\b(?:subs?|suscri\w*|subscri\w*)\b/,
  onresub: /\b(?:re-?sub\w*|resuscri\w*|renov\w*|renew\w*)\b/,
  ongift: /\b(?:regal\w*|gift\w*)\b/,
  onbits: /\b(?:bits?|cheers?)\b/,
  onraid: /\braid\w*\b/,
  onstreamonline: /\b(?:empie\w*|empez\w*|arran\w*|comien\w*|prend\w*|starts?|go(?:es)? live)\b/,
  onstreamoffline: /\b(?:termin\w*|apag\w*|ends?|offline)\b/,
  onchannelupdate: /\b(?:cambi\w*|changes?)\b.*\b(?:titulo|categoria|juego|title|category|game)\b/,
};
/** Something that happens, or how it is answered: a command that counts the followers is not one. */
const HAPPENS = /\b(?:cuando|cada vez|when\w*|every time|agrade\w*|gracias|thank\w*|salud\w*|welcome\w*|bienveni\w*|avis\w*|anunci\w*|announce\w*|eventos?|events?|alert\w*|overlay|obs|pantalla|screen)\b/;
const ALERT = /\b(?:alert\w*|overlay|obs|pantalla|screen)\b/;

/** The events a message speaks of. */
export const matchEvents = (text: string): EventPresetKey[] => {
  const simple = plain(text);
  return HAPPENS.test(simple) ? EVENT_PRESET_KEYS.filter((event) => EVENT_WORDS[event].test(simple)) : [];
};

export const asksForAlert = (text: string): boolean => ALERT.test(plain(text));

const hasBaseAlert = (event: EventPresetKey): event is BaseAlertEvent => (BASE_ALERT_EVENTS as readonly string[]).includes(event);

/** What to send with a message, in its language. Without a canvas, no alert is offered. */
export const readyMadeFor = (text: string, events: EventPresetKey[], canvas: { width: number; height: number } | undefined, panelLanguage: Language): AiHelperReadyMade[] => {
  const language = messageLanguage(text, panelLanguage);
  return events.map((event) => ({
    event,
    action: eventPresetAction(language, event),
    ...(canvas && hasBaseAlert(event) ? { alert: baseAlertTrigger({ event, message: baseAlertMessage(language, event), withClip: true, ...canvas }) } : {}),
  }));
};
