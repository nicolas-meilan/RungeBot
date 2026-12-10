import type { ReactNode } from 'react';
import { DonateButton } from '../about/PanelDialogs';
import { cn } from './cn';

export { ArrowLeft as BackIcon } from 'lucide-react';

export const backLinkClass = 'inline-flex w-fit items-center gap-1.5 text-[13px] font-medium text-fg-muted no-underline hover:text-fg [&_svg]:size-4';

/** The top of a page: a way back, its title (the page's h1), a line about it, its main actions, and last the heart that opens the donations. */
export const PageHeader = ({ title, titleId, description, actions, back }: {
  title: ReactNode;
  titleId?: string;
  description?: ReactNode;
  actions?: ReactNode;
  /** A <Link className={backLinkClass}> to the page above, with <BackIcon />. */
  back?: ReactNode;
}) => (
  <header className="mb-6 flex flex-col gap-3">
    {back}
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 id={titleId} className="m-0 truncate text-2xl font-bold tracking-tight text-fg sm:text-[28px]">{title}</h1>
        {description && <p className="mt-1.5 mb-0 max-w-3xl text-sm text-fg-muted">{description}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2.5">{actions}<DonateButton /></div>
    </div>
  </header>
);

/** A list with nothing in it yet: what it is for and how to add the first one. */
export const EmptyState = ({ icon, title, children, action }: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) => (
  <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center">
    <span className="grid size-12 place-items-center rounded-xl bg-accent-soft text-accent [&_svg]:size-6" aria-hidden>{icon}</span>
    <p className="m-0 text-[15px] font-semibold text-fg">{title}</p>
    {children && <p className="m-0 max-w-md text-sm text-fg-muted">{children}</p>}
    {action}
  </div>
);

/** Vertical rhythm between the cards of a page. */
export const Stack = ({ className, children }: { className?: string; children: ReactNode }) => (
  <div className={cn('flex flex-col gap-5', className)}>{children}</div>
);

/** The initials of a name in a colored square, as an avatar. */
export const Avatar = ({ name, className }: { name: string; className?: string }) => (
  <span
    className={cn('grid size-9 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-accent to-twitch text-sm font-bold text-white uppercase', className)}
    aria-hidden
  >
    {name.replace(/^[^a-z0-9]+/i, '').slice(0, 2) || '?'}
  </span>
);
