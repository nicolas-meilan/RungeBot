import * as RadixSwitch from '@radix-ui/react-switch';
import type { ReactNode } from 'react';
import { cn } from './cn';

/** The switch alone, beside a text of its own. `soft`: for many in a list, so they do not shout. */
export const Toggle = ({ soft = false, className, ...props }: RadixSwitch.SwitchProps & { soft?: boolean }) => (
  <RadixSwitch.Root
    {...props}
    className={cn(
      'relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border border-line-strong bg-bg transition-colors',
      'disabled:cursor-default disabled:opacity-60',
      soft ? 'data-[state=checked]:border-accent/60 data-[state=checked]:bg-accent-soft' : 'data-[state=checked]:border-accent data-[state=checked]:bg-accent',
      className,
    )}
  >
    <RadixSwitch.Thumb
      className={cn(
        'block size-[18px] translate-x-[3px] rounded-full bg-fg-muted shadow transition-transform data-[state=checked]:translate-x-[22px]',
        soft ? 'data-[state=checked]:bg-accent' : 'data-[state=checked]:bg-on-accent',
      )}
    />
  </RadixSwitch.Root>
);

/** An on/off setting (role switch), named by its label and described by its hint. */
export const Switch = ({ id, checked, onCheckedChange, disabled, label, hint }: {
  id: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  label: ReactNode;
  hint?: ReactNode;
}) => (
  <div className="flex items-start justify-between gap-6">
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="cursor-pointer text-sm font-medium text-fg">{label}</label>
      {hint && <span id={`${id}-hint`} className="text-xs leading-relaxed text-fg-muted">{hint}</span>}
    </div>
    <Toggle id={id} className="mt-0.5" checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} aria-describedby={hint ? `${id}-hint` : undefined} />
  </div>
);
