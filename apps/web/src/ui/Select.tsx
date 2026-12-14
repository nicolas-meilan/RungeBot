import * as RadixSelect from '@radix-ui/react-select';
import { Check, ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from './cn';
import { controlClass } from './form';

export interface SelectOption {
  value: string;
  label: ReactNode;
  /** Shown on the right of the option, in the list only. */
  detail?: ReactNode;
}

/**
 * A dark select with its own list (the native one opens white on some systems). Its trigger is a
 * button with `id`, so a <label htmlFor> names it. Values cannot be empty: use `placeholder`.
 */
export const Select = ({ id, value, onValueChange, options, placeholder, disabled, className, ...aria }: {
  id?: string;
  value: string | undefined;
  onValueChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
  'aria-describedby'?: string;
}) => (
  <RadixSelect.Root value={value || undefined} onValueChange={onValueChange} disabled={disabled}>
    <RadixSelect.Trigger
      id={id}
      className={cn(
        controlClass,
        'flex h-10 cursor-pointer items-center justify-between gap-2 text-left data-[placeholder]:text-fg-muted data-[state=open]:border-accent',
        className,
      )}
      {...aria}
    >
      <span className="truncate"><RadixSelect.Value placeholder={placeholder} /></span>
      <RadixSelect.Icon className="shrink-0 text-fg-muted">
        <ChevronDown className="size-4" aria-hidden />
      </RadixSelect.Icon>
    </RadixSelect.Trigger>
    <RadixSelect.Portal>
      <RadixSelect.Content
        position="popper"
        sideOffset={6}
        style={{ zIndex: 1001 }}
        className={cn(
          'z-50 max-h-[min(var(--radix-select-content-available-height),320px)] min-w-[var(--radix-select-trigger-width)] overflow-hidden',
          'rounded-xl border border-line-strong bg-raised text-fg shadow-pop',
          'data-[state=open]:animate-[select-in_120ms_ease-out]',
        )}
      >
        <RadixSelect.Viewport className="p-1.5">
          {options.map((option) => (
            <RadixSelect.Item
              key={option.value}
              value={option.value}
              className={cn(
                'relative flex h-9 cursor-pointer items-center gap-2 rounded-md pr-3 pl-8 text-sm text-fg-soft outline-none select-none',
                'data-[highlighted]:bg-active data-[highlighted]:text-fg data-[state=checked]:font-semibold data-[state=checked]:text-fg',
              )}
            >
              <RadixSelect.ItemIndicator className="absolute left-2.5 inline-flex text-accent">
                <Check className="size-4" aria-hidden />
              </RadixSelect.ItemIndicator>
              <RadixSelect.ItemText>{option.label}</RadixSelect.ItemText>
              {option.detail && <span className="ml-auto pl-3 text-xs font-normal text-fg-muted">{option.detail}</span>}
            </RadixSelect.Item>
          ))}
        </RadixSelect.Viewport>
      </RadixSelect.Content>
    </RadixSelect.Portal>
  </RadixSelect.Root>
);
