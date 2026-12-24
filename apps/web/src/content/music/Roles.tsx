import { ChevronDown } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { allowedRolesLabel } from '../commands/commandForm';
import { RoleChoice } from '../commands/RoleChoice';

/** On small screens the checkboxes of the roles take too much room: this opens them. It only says aloud which ones there are. */
export const RolesButton = ({ label, roles, open, controls, onOpenChange }: {
  label: string;
  roles: string[];
  open: boolean;
  controls: string;
  onOpenChange: (open: boolean) => void;
}) => (
  <Button
    variant="ghost" size="icon" className="text-fg-muted sm:hidden"
    aria-label={`${label}: ${allowedRolesLabel(roles)}`} aria-expanded={open} aria-controls={controls} onClick={() => onOpenChange(!open)}
  >
    <ChevronDown aria-hidden className={cn('transition-transform', open && 'rotate-180')} />
  </Button>
);

/** Who can use something of the music: the checkboxes of the commands in one line, saved as they are changed. On small screens, only while it is open. */
export const RolesLine = ({ id, legend, roles: stored, open, onSave }: {
  id: string;
  legend: string;
  roles: string[];
  open: boolean;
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
    <div id={id} className={cn('mt-1.5', !open && 'max-sm:hidden')}>
      <RoleChoice compact id={`${id}-roles`} legend={legend} allowedRoles={roles} onChange={change} />
    </div>
  );
};
