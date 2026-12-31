import type { DocsLanguage as Language } from '../docs/model';
import { eventPresetAction } from '../content/events/eventPresets';

/*
 * What the first-run pack shows before anything is added: the bot thanking each event in the chat and its
 * alert on screen, filled with sample data. The texts are the presets' own (a test runs them in the engine
 * with the same data), so the preview says what the bot will say.
 */

/** The events the preview goes through, in order: those of the base alerts (a test keeps them equal). */
export const PREVIEW_EVENTS = ['onfollow', 'onsub', 'onresub', 'ongift', 'onbits', 'onraid'] as const;
export type PreviewEvent = typeof PREVIEW_EVENTS[number];

/** Sample data for every event of the preview: its non-anonymous, non-gift case. */
export const PREVIEW_SAMPLE: Record<string, string> = {
  user_name: 'lunavioleta',
  user_login: 'lunavioleta',
  is_gift: 'false',
  is_anonymous: 'false',
  total: '5',
  cumulative_months: '8',
  bits: '100',
  from_broadcaster_user_name: 'elcapo_tv',
  from_broadcaster_user_login: 'elcapo_tv',
  viewers: '42',
};

/** A template with the sample's {DATA...} filled in. */
export const fillPreviewSample = (template: string): string => template.replace(/\{DATA\.(\w+)\}/g, (whole, field: string) => PREVIEW_SAMPLE[field] ?? whole);

/** The `else` branch of a preset that is a single {if=(condition / then / else)}: the sample is never anonymous nor a gift. */
const elseBranch = (template: string): string => {
  const branches = /^\{if=\(.*? \/ (.*?) \/ (.*)\)\}$/.exec(template);
  return branches ? branches[2]! : template;
};

/** What the bot says in the chat for the event, with the sample data. */
export const previewThanks = (language: Language, event: PreviewEvent): string => fillPreviewSample(elseBranch(eventPresetAction(language, event))).trim();
