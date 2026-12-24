import { ChevronDown } from 'lucide-react';
import { useRef, useState } from 'react';
import { cn } from '../../ui/cn';
import { allowedRolesLabel } from '../commands/commandForm';
import { RoleChoice } from '../commands/RoleChoice';

/** The roles something lets in, in short: pressing it opens the checkboxes that change them. */
export const RolesButton = ({ label, roles, open, controls, onOpenChange }: {
  label: string;
  roles: string[];
  open: boolean;
  controls: string;
  onOpenChange: (open: boolean) => void;
}) => (
  <button
    type="button" aria-label={`${label}: ${allowedRolesLabel(roles)}`} aria-expanded={open} aria-controls={controls} onClick={() => onOpenChange(!open)}
    className="flex min-h-8 max-w-[9.5rem] shrink-0 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1 text-right text-[13px] leading-snug text-fg-muted hover:text-fg"
  >
    {allowedRolesLabel(roles)}<ChevronDown aria-hidden className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-180')} />
  </button>
);

/** The checkboxes of a command, saved as they are changed. */
export const RolesEditor = ({ id, legend, hint, roles: stored, onSave }: {
  id: string;
  legend: string;
  hint?: string;
  roles: string[];
  onSave: (roles: string[]) => Promise<boolean>;
}) => {
  // What was chosen counts for the next choice at once, before the server answers.
  const [roles, setRoles] = useState(stored);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const change = (next: string[]) => {
    setRoles(next);
    saving.current = saving.current.then(async () => { if (!await onSave(next)) setRoles(stored); });
  };
  return (
    <div id={id} className="mt-1 mb-2 rounded-md bg-raised px-3.5 py-3">
      <RoleChoice id={`${id}-roles`} legend={legend} hint={hint} allowedRoles={roles} onChange={change} />
    </div>
  );
};
