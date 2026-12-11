import type { ComponentProps, ReactNode } from 'react';
import { cn } from './cn';

export const Card = ({ className, ...props }: ComponentProps<'section'>) => (
  <section className={cn('flex flex-col gap-4 rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6', className)} {...props} />
);

/**
 * The head of a card: its title (an h2 with `id`, for aria-labelledby), a line under it, and actions on the right.
 * Without the line, the title and the actions are centered on the icon's height.
 */
export const CardHeader = ({ id, title, description, actions, icon, className }: {
  id?: string;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  icon?: ReactNode;
  className?: string;
}) => (
  <div className={cn('flex flex-wrap justify-between gap-3 pb-1', description ? 'items-start' : 'items-center', className)}>
    <div className={cn('flex min-w-0 gap-3', description ? 'items-start' : 'items-center')}>
      {icon && <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent [&_svg]:size-[18px]', description && 'mt-0.5')}>{icon}</span>}
      <div className="min-w-0">
        <h2 id={id} className="m-0 text-base font-semibold text-fg">{title}</h2>
        {description && <p className="mt-1 mb-0 text-sm text-fg-muted">{description}</p>}
      </div>
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);
