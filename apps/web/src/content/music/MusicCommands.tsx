import { ChevronDown, SquareTerminal } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MusicCommand, MusicState } from '@runge-bot/contracts/music';
import { Button } from '../../ui/Button';
import { Card, CardHeader } from '../../ui/Card';
import { cn } from '../../ui/cn';
import { CommandAliasBadge } from '../../ui/CommandAliasBadge';
import { Switch } from '../../ui/Switch';
import { allowedRolesLabel } from '../commands/commandForm';
import { RoleChoice } from '../commands/RoleChoice';
import type { en } from '../../i18n/en';
import { MUSIC_COMMAND, MUSIC_SHORTCUT_TARGETS } from './music';
import { NameTakenNotice } from './NameTakenNotice';
import { useMusicWrite } from './useMusic';

type CommandName = keyof typeof en.music.commands.does;

const rowClass = 'flex flex-col gap-3 rounded-xl border border-line bg-bg/40 px-4 py-3';

const CommandRow = ({ command }: { command: MusicCommand }) => {
  const { t } = useTranslation();
  const id = useId();
  const { send, pending } = useMusicWrite();
  const [open, setOpen] = useState(false);
  const { name, enabled, allowedRoles } = command;
  const does = t(`music.commands.does.${name as CommandName}`);
  const save = (changes: Partial<MusicCommand>) => send('PUT', ['commands', name], { enabled, allowedRoles, ...changes }, t('music.toast.saved'));
  return (
    <li className={rowClass}>
      <Switch
        id={`${id}-enabled`} checked={enabled} disabled={pending} onCheckedChange={(checked) => void save({ enabled: checked })}
        label={<CommandAliasBadge>{`${MUSIC_COMMAND} ${name}`}</CommandAliasBadge>} hint={does}
      />
      <Button variant="ghost" size="sm" className="-ml-2 w-fit" aria-expanded={open} aria-controls={`${id}-roles-box`} onClick={() => setOpen(!open)}>
        {t('music.commands.who', { roles: allowedRolesLabel(allowedRoles) })}
        <ChevronDown aria-hidden className={cn('transition-transform', open && 'rotate-180')} />
      </Button>
      <div id={`${id}-roles-box`} hidden={!open}>
        <RoleChoice id={`${id}-roles`} allowedRoles={allowedRoles} disabled={pending} onChange={(roles) => void save({ allowedRoles: roles })} />
      </div>
    </li>
  );
};

/** The commands that come with the music, turned on and off one by one. */
export const MusicCommandsCard = ({ state }: { state: MusicState }) => {
  const { t } = useTranslation();
  const id = useId();
  const { send, pending } = useMusicWrite();
  return (
    <Card aria-labelledby="music-commands-title" className="xl:col-span-2">
      <CardHeader id="music-commands-title" title={t('music.commands.title')} icon={<SquareTerminal aria-hidden />} description={t('music.commands.description')} />
      <h3 className="m-0 text-sm font-semibold text-fg">{t('music.commands.shortcuts')}</h3>
      <ul data-first-create="music-commands" className="m-0 grid list-none items-start gap-3 p-0 lg:grid-cols-2">
        {state.shortcuts.map(({ name, enabled, taken }) => (
          <li key={name} className={rowClass}>
            <Switch
              id={`${id}-${name}`} checked={enabled} disabled={pending || taken}
              label={<CommandAliasBadge>{`!${name}`}</CommandAliasBadge>} hint={t('music.commands.sameAs', { command: `${MUSIC_COMMAND} ${MUSIC_SHORTCUT_TARGETS[name] ?? ''}` })}
              onCheckedChange={(checked) => void send('PUT', ['shortcuts', name], { enabled: checked }, t('music.toast.saved'))}
            />
            {taken && <NameTakenNotice name={name} title={t('music.shortcutTaken.title', { name: `!${name}` })}>{t('music.shortcutTaken.text')}</NameTakenNotice>}
          </li>
        ))}
      </ul>
      <h3 className="m-0 text-sm font-semibold text-fg">{t('music.commands.all')}</h3>
      <ul className="m-0 grid list-none items-start gap-3 p-0 lg:grid-cols-2">
        {state.commands.map((command) => <CommandRow key={command.name} command={command} />)}
      </ul>
    </Card>
  );
};
