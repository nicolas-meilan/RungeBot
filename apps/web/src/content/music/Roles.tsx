import { useRef, useState } from 'react';
import { RoleChoice } from '../commands/RoleChoice';

/** Who can use something of the music: the checkboxes of the commands in one line, saved as they are changed. */
export const RolesLine = ({ id, legend, roles: stored, onSave }: {
  id: string;
  legend: string;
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
  return <RoleChoice compact id={id} legend={legend} allowedRoles={roles} onChange={change} />;
};
