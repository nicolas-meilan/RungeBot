import type { ComponentProps, ReactNode } from 'react';
import { cn } from './cn';

/** Inputs, textareas, and the select's trigger share this look. */
export const controlClass = cn(
  'w-full rounded-lg border border-line-strong bg-bg px-3.5 text-sm text-fg placeholder:text-fg-muted/70',
  'transition-[border-color,box-shadow,background-color] duration-150 outline-none',
  'hover:border-fg-muted/50 focus-visible:border-accent focus-visible:ring-4 focus-visible:ring-accent/20 focus-visible:outline-none',
  'aria-[invalid=true]:border-error aria-[invalid=true]:ring-error/20 disabled:opacity-60',
);

export const Input = ({ className, ...props }: ComponentProps<'input'>) => (
  <input className={cn(controlClass, 'h-10', className)} {...props} />
);

/** For JSON, so it is not spell-checked. Texts with variables use <TemplateField>. */
export const Textarea = ({ className, ...props }: ComponentProps<'textarea'>) => (
  <textarea spellCheck={false} className={cn(controlClass, 'min-h-28 resize-y py-2.5 font-mono text-[13px] leading-relaxed', className)} {...props} />
);

export const Label = ({ className, ...props }: ComponentProps<'label'>) => (
  // eslint-disable-next-line jsx-a11y/label-has-associated-control -- callers pass htmlFor or wrap the control.
  <label className={cn('text-[13px] font-medium text-fg-soft', className)} {...props} />
);

export const Hint = ({ className, ...props }: ComponentProps<'span'>) => (
  <span className={cn('text-xs leading-relaxed text-fg-muted', className)} {...props} />
);

/** A label (with an optional action beside it, such as a help button), its control, and a hint under it. */
export const Field = ({ label, labelAction, htmlFor, hint, hintId, className, children }: {
  label?: ReactNode;
  labelAction?: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  hintId?: string;
  className?: string;
  children: ReactNode;
}) => (
  <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
    {labelAction ? (
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        {label && <Label htmlFor={htmlFor}>{label}</Label>}
        {labelAction}
      </div>
    ) : label && <Label htmlFor={htmlFor}>{label}</Label>}
    {children}
    {hint && <Hint id={hintId}>{hint}</Hint>}
  </div>
);

/** A native checkbox with its text, for choices inside a form. */
export const Checkbox = ({ children, className, small = false, ...props }: Omit<ComponentProps<'input'>, 'type'> & { small?: boolean; children: ReactNode }) => (
  <label className={cn('inline-flex cursor-pointer items-center text-fg-soft select-none', small ? 'min-h-8 gap-2 text-xs' : 'min-h-10 gap-3 text-sm', className)}>
    <input
      type="checkbox"
      className={cn(
        'grid shrink-0 cursor-pointer appearance-none place-content-center border border-line-strong bg-bg transition-colors',
        small ? 'size-4 rounded-[4px]' : 'size-[18px] rounded-[5px]',
        'checked:border-accent checked:bg-accent hover:border-fg-muted/60',
        "before:size-2.5 before:scale-0 before:bg-on-accent before:transition-transform before:content-[''] before:[clip-path:polygon(14%_44%,0_65%,50%_100%,100%_16%,80%_0%,43%_62%)] checked:before:scale-100",
      )}
      {...props}
    />
    <span>{children}</span>
  </label>
);

/** Fields side by side when there is room, one under the other when not. */
export const FormRow = ({ className, ...props }: ComponentProps<'div'>) => (
  <div className={cn('grid gap-4 sm:grid-cols-2', className)} {...props} />
);

export const FormActions = ({ className, ...props }: ComponentProps<'div'>) => (
  <div className={cn('flex flex-wrap items-center gap-2.5 pt-1', className)} {...props} />
);
