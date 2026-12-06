import type { ChannelAccess } from '@twitch-bot/contracts/session';

/** The pages of a channel, below /channels/$channelId. */
export type SectionPath = '' | '/commands' | '/events' | '/timers' | '/lists' | '/variables';

export interface Section {
  label: string;
  /** Where it opens; without one it is not built yet and shows as coming soon. */
  path?: SectionPath;
  /** Only the broadcaster sees it (the API keeps these routes for them: @BroadcasterOnly). */
  broadcasterOnly?: boolean;
}

/** The sections of a channel, in menu order. Home is the channel's page; the ones without a path arrive in C4. */
export const SECTIONS: Section[] = [
  { label: 'Home', path: '' },
  { label: 'Commands', path: '/commands' },
  { label: 'Events', path: '/events' },
  { label: 'Timers', path: '/timers' },
  { label: 'Lists', path: '/lists' },
  { label: 'Variables', path: '/variables', broadcasterOnly: true },
  { label: 'Settings', broadcasterOnly: true },
  { label: 'Overlay', broadcasterOnly: true },
  { label: 'Export & import', broadcasterOnly: true },
];

export const sectionsFor = (access: ChannelAccess): Section[] => SECTIONS.filter((section) => (
  !section.broadcasterOnly || access === 'broadcaster'
));
