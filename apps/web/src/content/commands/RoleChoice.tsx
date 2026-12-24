import { useTranslation } from 'react-i18next';
import { Checkbox, Hint } from '../../ui/form';
import { ROLE_DISPLAY_ORDER, roleLabel } from './commandForm';

const CHOSEN_ROLES = ROLE_DISPLAY_ORDER.filter((role) => role !== 'BASIC' && role !== 'BROADCASTER');

/** Who can use a command: everyone, or each role on its own (none is only the broadcaster). */
export const RoleChoice = ({ id, legend, hint, allowedRoles, disabled = false, onChange }: {
  id: string;
  /** What the roles are for, when it is not using a command, and what to say about them. */
  legend?: string;
  hint?: string;
  allowedRoles: string[];
  disabled?: boolean;
  onChange: (allowedRoles: string[]) => void;
}) => {
  const { t } = useTranslation();
  const everyone = allowedRoles.includes('BASIC');
  const toggle = (role: string, checked: boolean) => {
    // Everyone and individual roles are mutually exclusive.
    if (role === 'BASIC') {
      onChange(checked ? ['BASIC'] : []);
      return;
    }
    const next = checked
      ? [...allowedRoles.filter((allowed) => allowed !== 'BASIC'), role]
      : allowedRoles.filter((allowed) => allowed !== role);
    onChange(CHOSEN_ROLES.every((candidate) => next.includes(candidate)) ? ['BASIC'] : next);
  };
  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5" aria-describedby={`${id}-hint`} disabled={disabled}>
      <legend className="mb-1.5 text-[13px] font-medium text-fg-soft">{legend ?? t('commandEditor.role')}</legend>
      <div className="flex flex-wrap gap-x-5">
        {ROLE_DISPLAY_ORDER.map((role) => (role === 'BROADCASTER'
          // The broadcaster is implicit for role access; selecting it from Everyone means broadcaster only.
          ? <Checkbox key={role} checked={!everyone} disabled={!everyone} onChange={() => onChange([])}>{roleLabel(role)}</Checkbox>
          : <Checkbox key={role} checked={allowedRoles.includes(role)} onChange={(event) => toggle(role, event.target.checked)}>{roleLabel(role)}</Checkbox>
        ))}
      </div>
      <Hint id={`${id}-hint`}>
        {hint ?? (everyone ? t('commandEditor.rolesEveryoneHint') : allowedRoles.length === 0 ? t('commandEditor.rolesNoneHint') : t('commandEditor.rolesHint'))}
      </Hint>
    </fieldset>
  );
};
