import { Fragment, useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { MusicCommand, MusicShortcut, MusicState } from '@runge-bot/contracts/music';
import { cn } from '../../ui/cn';
import { CommandAliasBadge } from '../../ui/CommandAliasBadge';
import { Toggle } from '../../ui/Switch';
import type { en } from '../../i18n/en';
import { MUSIC_COMMAND, MUSIC_SHORTCUT_TARGETS } from './music';
import { NameTakenNotice } from './NameTakenNotice';
import { RolesLine } from './Roles';
import { useMusicWrite } from './useMusic';

type CommandName = keyof typeof en.music.commands.does;

/** What the chat asks for, and what handles the music. */
const VIEWER_COMMANDS: readonly string[] = ['request', 'current', 'next', 'list', 'playlist'];

const rowClass = 'border-b border-line py-3 last:border-b-0';

/**
 * A command: its name, what it does, who uses it, and whether it is on. With room, the roles go beside the name, in the
 * same columns from one command to the next; without it, under what it does.
 */
const CommandLine = ({ command, detail, off, roles, children }: { command: string; detail: string; off: boolean; roles?: ReactNode; children: ReactNode }) => {
  const dimmed = off && 'opacity-60';
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 sm:grid-cols-[9rem_minmax(0,1fr)_auto] sm:gap-x-4">
      <div className={cn('sm:col-start-1 sm:row-start-1', dimmed)}><CommandAliasBadge>{command}</CommandAliasBadge></div>
      <p className={cn('col-start-1 row-start-2 m-0 text-[13px] leading-snug text-fg-soft sm:col-span-2', dimmed)}>{detail}</p>
      {roles && <div className={cn('col-span-2 row-start-3 sm:col-start-2 sm:row-start-1', dimmed)}>{roles}</div>}
      <div className="col-start-2 row-span-2 row-start-1 flex sm:col-start-3 sm:row-span-1 sm:row-start-2">{children}</div>
    </div>
  );
};

const ShortcutRow = ({ shortcut: { name, enabled, taken }, target }: { shortcut: MusicShortcut; target: string }) => {
  const { t } = useTranslation();
  const { send, pending } = useMusicWrite();
  const written = `!${name}`;
  return (
    <li className={rowClass}>
      <CommandLine command={written} detail={t('music.commands.shortcut', { command: target })} off={!enabled}>
        <Toggle soft aria-label={written} checked={enabled} disabled={pending || taken} onCheckedChange={(checked) => void send('PUT', ['shortcuts', name], { enabled: checked }, t('music.toast.saved'))} />
      </CommandLine>
    </li>
  );
};

const CommandRow = ({ command, guideTarget }: { command: MusicCommand; guideTarget?: string }) => {
  const { t } = useTranslation();
  const id = useId();
  const { send, pending } = useMusicWrite();
  const { name, enabled, allowedRoles } = command;
  const written = `${MUSIC_COMMAND} ${name}`;
  const who = t('music.commands.who', { command: written });
  const save = (changes: Partial<MusicCommand>) => send('PUT', ['commands', name], { enabled, allowedRoles, ...changes }, t('music.toast.saved'));
  return (
    <li className={rowClass} data-first-create={guideTarget}>
      <CommandLine command={written} detail={t(`music.commands.does.${name as CommandName}`)} off={!enabled}
        roles={<RolesLine id={`${id}-who`} legend={who} roles={allowedRoles} onSave={(roles) => save({ allowedRoles: roles })} />}>
        <Toggle soft aria-label={written} checked={enabled} disabled={pending} onCheckedChange={(checked) => void save({ enabled: checked })} />
      </CommandLine>
    </li>
  );
};

/** The commands that come with the music: who uses each one, and whether it is on. */
export const MusicCommands = ({ state: { commands, shortcuts } }: { state: MusicState }) => {
  const { t } = useTranslation();
  const id = useId();
  return (
    <>
      {shortcuts.filter(({ taken }) => taken).map(({ name }) => (
        <NameTakenNotice key={name} name={name} title={t('music.shortcutTaken.title', { name: `!${name}` })}>{t('music.shortcutTaken.text')}</NameTakenNotice>
      ))}
      {(['viewers', 'handle'] as const).map((group) => (
        <section key={group} aria-labelledby={`${id}-${group}`}>
          <h3 id={`${id}-${group}`} className="m-0 text-[13px] font-semibold text-fg-muted">{t(`music.commands.${group}`)}</h3>
          <ul className="m-0 list-none p-0">
            {commands.filter(({ name }) => VIEWER_COMMANDS.includes(name) === (group === 'viewers')).map((command) => (
              <Fragment key={command.name}>
                <CommandRow command={command} guideTarget={command.name === 'request' ? 'music-commands' : undefined} />
                {shortcuts.filter(({ name }) => MUSIC_SHORTCUT_TARGETS[name] === command.name).map((shortcut) => (
                  <ShortcutRow key={shortcut.name} shortcut={shortcut} target={`${MUSIC_COMMAND} ${command.name}`} />
                ))}
              </Fragment>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
};
