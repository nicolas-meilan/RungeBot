import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from './cn';

/** The panel's buttons. Links that look like buttons take the same classes (`buttonVariants`). */
export const buttonVariants = cva(
  [
    'inline-flex shrink-0 items-center justify-center gap-2 rounded-lg font-semibold whitespace-nowrap no-underline select-none',
    'transition-[background-color,border-color,color,box-shadow,transform] duration-150 active:translate-y-px',
    'disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
  ],
  {
    variants: {
      variant: {
        primary: 'bg-accent text-on-accent shadow-[0_6px_20px_-8px] shadow-accent/60 hover:bg-accent-strong hover:text-on-accent',
        secondary: 'border border-line-strong bg-raised text-fg hover:border-fg-muted/60 hover:bg-active hover:text-fg',
        ghost: 'text-fg-soft hover:bg-raised hover:text-fg',
        danger: 'border border-line-strong bg-transparent text-error hover:border-error/60 hover:bg-error-soft hover:text-error',
        dangerSolid: 'border border-error/70 bg-error-soft text-error hover:bg-error/20 hover:text-error',
        twitch: 'bg-twitch text-white shadow-[0_8px_24px_-10px] shadow-twitch/70 hover:bg-twitch-hover hover:text-white',
      },
      size: {
        sm: 'h-8 px-3 text-xs',
        md: 'h-10 px-4 text-sm',
        lg: 'h-12 px-6 text-base',
        icon: 'size-9',
        iconSm: 'size-8 rounded-md',
      },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
);

export type ButtonVariants = VariantProps<typeof buttonVariants>;

export const Button = ({ className, variant, size, asChild = false, type = 'button', ...props }: ComponentProps<'button'> & ButtonVariants & {
  /** Renders its child (a Link or an <a>) with the button's look. */
  asChild?: boolean;
}) => {
  if (asChild) return <Slot className={cn(buttonVariants({ variant, size }), className)} {...props} />;
  return <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
};
