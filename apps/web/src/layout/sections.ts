import type { ChannelAccess } from '@runge-bot/contracts/session';
import type { en } from '../i18n/en';

/** The pages of a channel, below /channels/$channelId. */
export type SectionPath = '' | '/bot' | '/commands' | '/reactions' | '/events' | '/timers' | '/lists' | '/settings' | '/ai' | '/overlay' | '/music' | '/giveaways';

export interface Section {
  /** The translation key of its name. */
  labelKey: `sections.${keyof typeof en.sections}`;
  /** Where it opens. */
  path: SectionPath;
  /** The menu draws a line between one group and the next. */
  group: number;
  /** Other pages that are tabs of this one: the menu marks it there too. */
  tabs?: string[];
  /** Only the broadcaster sees it (the API keeps these routes for them: @BroadcasterOnly). */
  broadcasterOnly?: boolean;
}

/**
 * The sections of a channel, in menu order; a line separates each group. Home is the channel's page. Discord,
 * private variables and export and import are tabs of Settings (channelAdmin/SettingsTabs).
 */
export const SECTIONS: Section[] = [
  { labelKey: 'sections.home', path: '', group: 1 },
  { labelKey: 'sections.commands', path: '/commands', group: 1 },
  { labelKey: 'sections.reactions', path: '/reactions', group: 1 },
  { labelKey: 'sections.events', path: '/events', group: 1 },
  { labelKey: 'sections.timers', path: '/timers', group: 1 },
  { labelKey: 'sections.lists', path: '/lists', group: 1 },
  { labelKey: 'sections.overlay', path: '/overlay', group: 2, broadcasterOnly: true },
  { labelKey: 'sections.music', path: '/music', group: 2 },
  { labelKey: 'sections.giveaways', path: '/giveaways', group: 2 },
  { labelKey: 'sections.ai', path: '/ai', group: 3, broadcasterOnly: true },
  { labelKey: 'sections.bot', path: '/bot', group: 3, broadcasterOnly: true },
  { labelKey: 'sections.settings', path: '/settings', group: 3, broadcasterOnly: true, tabs: ['/discord', '/variables', '/data'] },
];

export const sectionsFor = (access: ChannelAccess): Section[] => SECTIONS.filter((section) => (
  !section.broadcasterOnly || access === 'broadcaster'
));
