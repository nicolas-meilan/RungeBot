import { useState, type ReactNode } from 'react';
import { DeviceLoginDialog } from '../desktop/DeviceLoginDialog';
import { getDesktopBridge } from '../desktop/desktopBridge';
import { buttonVariants } from '../ui/Button';
import { cn } from '../ui/cn';
import { TwitchIcon, TwitchLoginLink } from '../ui/TwitchButton';
import { loginUrlOf, type LoginTarget } from './deviceLogin';

/**
 * The button of a Twitch login. In a browser, a link to the server's route, which goes to Twitch and back. In the
 * desktop app, Twitch's pages would refuse Google and other services, so it opens the login with a code
 * (DeviceLoginDialog), authorized in the browser or on a phone. `onStart`: when the person starts it (statistics).
 */
export const TwitchLoginAction = ({ target, children, size = 'md', className, onStart }: {
  target: LoginTarget;
  children: ReactNode;
  size?: 'md' | 'lg';
  className?: string;
  onStart?: () => void;
}) => {
  const [open, setOpen] = useState(false);
  if (!getDesktopBridge()) return <TwitchLoginLink size={size} className={className} href={loginUrlOf(target)} onClick={onStart}>{children}</TwitchLoginLink>;
  return (
    <>
      <button
        type="button"
        className={cn(buttonVariants({ variant: 'twitch', size }), '[&_svg]:size-[18px]', className)}
        onClick={() => { onStart?.(); setOpen(true); }}
      >
        <TwitchIcon />
        {children}
      </button>
      {open && <DeviceLoginDialog target={target} onClose={() => setOpen(false)} />}
    </>
  );
};
