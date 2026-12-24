import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { DonateButton } from '../about/PanelDialogs';
import { cn } from './cn';

export { ArrowLeft as BackIcon } from 'lucide-react';

export const backLinkClass = 'inline-flex w-fit items-center gap-1.5 text-[13px] font-medium text-fg-muted no-underline hover:text-fg [&_svg]:size-4';

/** Where the Shell shows the page's header: above the part that scrolls, so the page never scrolls under it. */
export const PageHeaderSlot = createContext<HTMLElement | null>(null);

const PageHeaderContent = ({ title, titleId, titleAside, description, status, actions, back }: {
  title: ReactNode;
  /** Beside the title: the switch of what the page is about. */
  titleAside?: ReactNode;
  titleId?: string;
  description?: ReactNode;
  /** Under the line about the page, on every screen: the state of what the page is about. */
  status?: ReactNode;
  actions?: ReactNode;
  /** A <Link className={backLinkClass}> to the page above, with <BackIcon />. */
  back?: ReactNode;
}) => (
  <header data-testid="page-header" className="mb-6 flex flex-col gap-3">
    {back}
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 id={titleId} className="m-0 max-w-full truncate text-2xl font-bold tracking-tight text-fg sm:text-[28px]">{title}</h1>
          {titleAside}
        </div>
        {description && <p className="mt-1.5 mb-0 hidden max-w-3xl text-sm text-fg-muted lg:block">{description}</p>}
        {status && <div className="mt-2.5 flex flex-wrap items-center gap-2">{status}</div>}
      </div>
      <div className="flex flex-wrap items-center gap-2.5">{actions}<DonateButton /></div>
    </div>
  </header>
);

/**
 * The top of a page: a way back, its title (the page's h1), a line about it, its main actions, and last the heart that opens the donations.
 * Inside the Shell it shows in the Shell's header slot, which stays still while the page scrolls; on small screens it leaves out the line about the page.
 */
export const PageHeader = (props: Parameters<typeof PageHeaderContent>[0]) => {
  const slot = useContext(PageHeaderSlot);
  return slot ? createPortal(<PageHeaderContent {...props} />, slot) : <PageHeaderContent {...props} />;
};

/** A list with nothing in it yet: what it is for and how to add the first one. */
export const EmptyState = ({ icon, title, children, action, secondaryAction }: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  secondaryAction?: ReactNode;
}) => (
  <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line-strong px-6 py-10 text-center">
    <span className="grid size-12 place-items-center rounded-xl bg-accent-soft text-accent [&_svg]:size-6" aria-hidden>{icon}</span>
    <p className="m-0 text-[15px] font-semibold text-fg">{title}</p>
    {children && <p className="m-0 max-w-md text-sm text-fg-muted">{children}</p>}
    {(action || secondaryAction) && <div className="flex flex-wrap items-center justify-center gap-2">{action}{secondaryAction}</div>}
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
