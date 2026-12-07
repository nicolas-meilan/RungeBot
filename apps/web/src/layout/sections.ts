import type { ChannelAccess } from '@twitch-bot/contracts/session';

/** The pages of a channel, below /channels/$channelId. */
export type SectionPath = '' | '/commands' | '/events' | '/timers' | '/lists' | '/variables' | '/settings' | '/overlay' | '/data';

export interface Section {
  label: string;
  /** Where it opens. */
  path: SectionPath;
  /** Only the broadcaster sees it (the API keeps these routes for them: @BroadcasterOnly). */
  broadcasterOnly?: boolean;
}

/** The sections of a channel, in menu order. Home is the channel's page. */
export const SECTIONS: Section[] = [
  { label: 'Home', path: '' },
  { label: 'Commands', path: '/commands' },
  { label: 'Events', path: '/events' },
  { label: 'Timers', path: '/timers' },
  { label: 'Lists', path: '/lists' },
  { label: 'Variables', path: '/variables', broadcasterOnly: true },
  { label: 'Settings', path: '/settings', broadcasterOnly: true },
  { label: 'Overlay', path: '/overlay', broadcasterOnly: true },
  { label: 'Export & import', path: '/data', broadcasterOnly: true },
];

export const sectionsFor = (access: ChannelAccess): Section[] => SECTIONS.filter((section) => (
  !section.broadcasterOnly || access === 'broadcaster'
));
