import type { ReactNode } from 'react';

/** The alias chip shared by the command list and the overlay trigger list. */
export const CommandAliasBadge = ({ children }: { children: ReactNode }) => (
  <span className="rounded-md bg-accent-soft px-1.5 py-0.5 font-mono text-[13px] font-semibold text-accent">{children}</span>
);
