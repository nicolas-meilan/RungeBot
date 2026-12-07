import type { ComponentProps } from 'react';
import { buttonVariants } from './Button';
import { cn } from './cn';

/** Twitch's Glitch logo, unchanged (the path of Simple Icons, CC0). */
export const TwitchIcon = ({ className }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden focusable="false">
    <path d="M11.571 4.714h1.715v5.143H11.57zm4.715 0H18v5.143h-1.714zM6 0L1.714 4.286v15.428h5.143V24l4.286-4.286h3.428L22.286 12V0zm14.571 11.143l-3.428 3.428h-3.429l-3 3v-3H6.857V1.714h13.714Z" />
  </svg>
);

/** A Twitch login (OAuth) link: Twitch's purple and logo, so it reads as "log in with Twitch". */
export const TwitchLoginLink = ({ className, children, size = 'md', ...props }: ComponentProps<'a'> & { size?: 'md' | 'lg' }) => (
  <a className={cn(buttonVariants({ variant: 'twitch', size }), '[&_svg]:size-[18px]', className)} {...props}>
    <TwitchIcon />
    {children}
  </a>
);

/** The same look, disabled (no account to log in yet). */
export const TwitchLoginButtonDisabled = ({ className, children }: { className?: string; children: string }) => (
  <button type="button" className={cn(buttonVariants({ variant: 'twitch' }), '[&_svg]:size-[18px]', className)} disabled>
    <TwitchIcon />
    {children}
  </button>
);
