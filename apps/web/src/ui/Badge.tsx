import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from './cn';

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] leading-4 font-semibold tracking-wide whitespace-nowrap',
  {
    variants: {
      tone: {
        neutral: 'bg-active text-fg-soft',
        accent: 'bg-accent-soft text-accent',
        ok: 'bg-ok-soft text-ok',
        warn: 'bg-warn-soft text-warn',
        error: 'bg-error-soft text-error',
      },
    },
    defaultVariants: { tone: 'neutral' },
  },
);

export const Badge = ({ className, tone, ...props }: ComponentProps<'span'> & VariantProps<typeof badgeVariants>) => (
  <span className={cn(badgeVariants({ tone }), className)} {...props} />
);

/** The color of each HTTP method, as API tools show them. */
const METHOD_TONES: Record<string, VariantProps<typeof badgeVariants>['tone']> = {
  GET: 'ok', POST: 'accent', PUT: 'warn', PATCH: 'warn', DELETE: 'error',
};

export const MethodBadge = ({ method }: { method: string }) => (
  <Badge tone={METHOD_TONES[method.toUpperCase()] ?? 'neutral'} className="font-mono">{method.toUpperCase()}</Badge>
);

/** A state with a dot: green when on, gray when off. */
export const StatusPill = ({ on, children, className, ...props }: ComponentProps<'span'> & { on: boolean }) => (
  <span
    className={cn(
      'inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap',
      on ? 'bg-ok-soft text-ok' : 'bg-active text-fg-soft',
      className,
    )}
    {...props}
  >
    <span className={cn('size-2 rounded-full', on ? 'bg-ok-dot shadow-[0_0_0_3px] shadow-ok-dot/20' : 'bg-fg-muted/60')} aria-hidden />
    {children}
  </span>
);
