import type { ComponentProps, ReactNode } from 'react';
import { LanguageSelect } from '../i18n/LanguageSelect';
import { cn } from './cn';

/** The panel's background: a purple glow at the top over a faint grid that fades out to the edges. */
export const Backdrop = ({ className }: { className?: string }) => (
  <div className={cn('pointer-events-none absolute inset-0 overflow-hidden', className)} aria-hidden>
    <div className="absolute inset-0 bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,rgba(145,70,255,0.22),transparent_70%)]" />
    <div className="absolute inset-0 bg-[linear-gradient(to_right,#ffffff06_1px,transparent_1px),linear-gradient(to_bottom,#ffffff06_1px,transparent_1px)] bg-[size:48px_48px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" />
  </div>
);

/** A full window with one centered card: the login, choosing a username, and the pages outside a channel. */
export const AuthLayout = ({ children, className }: { children: ReactNode; className?: string }) => (
  <main className="relative grid min-h-dvh place-items-center overflow-hidden bg-bg px-4 py-16">
    <Backdrop />
    <LanguageSelect className="absolute top-4 right-4 w-40" />
    <div className={cn('relative w-full max-w-[460px]', className)}>{children}</div>
  </main>
);

export const AuthCard = ({ className, children, ...props }: ComponentProps<'section'>) => (
  <section className={cn('flex flex-col gap-6 rounded-3xl border border-line bg-surface/90 p-8 shadow-pop backdrop-blur sm:p-10', className)} {...props}>
    {children}
  </section>
);
