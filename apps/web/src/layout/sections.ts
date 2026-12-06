import type { ChannelAccess } from '@twitch-bot/contracts/session';

export interface Section {
  label: string;
  /** Only the broadcaster sees it (the API keeps these routes for them: @BroadcasterOnly). */
  broadcasterOnly?: boolean;
  /** Not built yet: it shows as coming soon. */
  soon?: boolean;
}

/** The sections of a channel, in menu order. Home is the channel's page; the rest arrive in C3 and C4. */
export const SECTIONS: Section[] = [
  { label: 'Home' },
  { label: 'Commands', soon: true },
  { label: 'Events', soon: true },
  { label: 'Timers', soon: true },
  { label: 'Lists', soon: true },
  { label: 'Variables', broadcasterOnly: true, soon: true },
  { label: 'Settings', broadcasterOnly: true, soon: true },
  { label: 'Overlay', broadcasterOnly: true, soon: true },
  { label: 'Export & import', broadcasterOnly: true, soon: true },
];

export const sectionsFor = (access: ChannelAccess): Section[] => SECTIONS.filter((section) => (
  !section.broadcasterOnly || access === 'broadcaster'
));
