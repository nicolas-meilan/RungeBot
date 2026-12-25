import type { ChannelAccess } from '@runge-bot/contracts/session';
import type { en } from '../i18n/en';

/** The pages of a channel, below /channels/$channelId. */
export type SectionPath = '' | '/bot' | '/commands' | '/reactions' | '/events' | '/timers' | '/lists' | '/variables' | '/settings' | '/ai' | '/overlay' | '/music' | '/giveaways' | '/data';

export interface Section {
  /** The translation key of its name. */
  labelKey: `sections.${keyof typeof en.sections}`;
  /** Where it opens. */
  path: SectionPath;
  /** Only the broadcaster sees it (the API keeps these routes for them: @BroadcasterOnly). */
  broadcasterOnly?: boolean;
}

/** The sections of a channel, in menu order. Home is the channel's page. */
export const SECTIONS: Section[] = [
  { labelKey: 'sections.home', path: '' },
  { labelKey: 'sections.commands', path: '/commands' },
  { labelKey: 'sections.reactions', path: '/reactions' },
  { labelKey: 'sections.events', path: '/events' },
  { labelKey: 'sections.timers', path: '/timers' },
  { labelKey: 'sections.lists', path: '/lists' },
  { labelKey: 'sections.overlay', path: '/overlay', broadcasterOnly: true },
  { labelKey: 'sections.music', path: '/music' },
  { labelKey: 'sections.giveaways', path: '/giveaways' },
  { labelKey: 'sections.ai', path: '/ai', broadcasterOnly: true },
  { labelKey: 'sections.bot', path: '/bot', broadcasterOnly: true },
  { labelKey: 'sections.variables', path: '/variables', broadcasterOnly: true },
  { labelKey: 'sections.settings', path: '/settings', broadcasterOnly: true },
  { labelKey: 'sections.data', path: '/data', broadcasterOnly: true },
];

export const sectionsFor = (access: ChannelAccess): Section[] => SECTIONS.filter((section) => (
  !section.broadcasterOnly || access === 'broadcaster'
));
