import type { ReactNode } from 'react';
import { cn } from '../../ui/cn';

/** One part of a card shared by several, divided by lines: what it is about beside its controls, or above them when there is no room. */
export const MusicSection = ({ id, title, description, icon, children }: { id: string; title: string; description?: ReactNode; icon: ReactNode; children: ReactNode }) => (
  <section aria-labelledby={id} className="grid gap-x-10 gap-y-5 border-t border-line py-7 first:border-t-0 first:pt-0 last:pb-0 xl:grid-cols-[17rem_minmax(0,1fr)]">
    <div className="flex min-w-0 items-start gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent [&_svg]:size-[18px]">{icon}</span>
      <div className="min-w-0">
        <h2 id={id} className={cn('m-0 text-base font-semibold text-fg', !description && 'leading-9')}>{title}</h2>
        {description && <p className="mt-1 mb-0 text-sm text-fg-muted">{description}</p>}
      </div>
    </div>
    <div className="flex min-w-0 flex-col gap-4">{children}</div>
  </section>
);
