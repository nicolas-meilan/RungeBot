import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { MusicCommand, MusicShortcut, MusicState } from '@runge-bot/contracts/music';
import { cn } from '../../ui/cn';
import { CommandAliasBadge } from '../../ui/CommandAliasBadge';
import { Toggle } from '../../ui/Switch';
import type { en } from '../../i18n/en';
import { MUSIC_COMMAND, MUSIC_SHORTCUT_TARGETS } from './music';
import { NameTakenNotice } from './NameTakenNotice';
import { RolesButton, RolesLine } from './Roles';
import { useMusicWrite } from './useMusic';

type CommandName = keyof typeof en.music.commands.does;

/** What the chat asks for, and what handles the music. */
const VIEWER_COMMANDS: readonly string[] = ['request', 'current', 'next', 'list', 'playlist'];

const rowClass = 'border-b border-line py-3 last:border-b-0';

/** A command as in the list of commands: its name first, and what it does under it. */
const CommandLine = ({ command, detail, off, children }: { command: string; detail: string; off: boolean; children: ReactNode }) => (
  <div className="flex items-center gap-1.5 sm:gap-3">
    <div className={cn('flex min-w-0 flex-1 flex-col items-start gap-1.5', off && 'opacity-60')}>
      <CommandAliasBadge>{command}</CommandAliasBadge>
      <p className="m-0 text-[13px] leading-snug text-fg-soft">{detail}</p>
    </div>
    {children}
  </div>
);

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
  const [open, setOpen] = useState(false);
  const save = (changes: Partial<MusicCommand>) => send('PUT', ['commands', name], { enabled, allowedRoles, ...changes }, t('music.toast.saved'));
  return (
    <li className={rowClass} data-first-create={guideTarget}>
      <CommandLine command={written} detail={t(`music.commands.does.${name as CommandName}`)} off={!enabled}>
        <RolesButton label={who} roles={allowedRoles} open={open} controls={`${id}-who`} onOpenChange={setOpen} />
        <Toggle soft aria-label={written} checked={enabled} disabled={pending} onCheckedChange={(checked) => void save({ enabled: checked })} />
      </CommandLine>
      <div className={cn(!enabled && 'opacity-60')}><RolesLine id={`${id}-who`} legend={who} roles={allowedRoles} open={open} onSave={(roles) => save({ allowedRoles: roles })} /></div>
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
              <CommandRow key={command.name} command={command} guideTarget={command.name === 'request' ? 'music-commands' : undefined} />
            ))}
          </ul>
        </section>
      ))}
      {shortcuts.length > 0 && (
        <section aria-labelledby={`${id}-shortcuts`}>
          <h3 id={`${id}-shortcuts`} className="m-0 text-[13px] font-semibold text-fg-muted">{t('music.commands.shortcuts')}</h3>
          <ul className="m-0 list-none p-0">
            {shortcuts.map((shortcut) => <ShortcutRow key={shortcut.name} shortcut={shortcut} target={`${MUSIC_COMMAND} ${MUSIC_SHORTCUT_TARGETS[shortcut.name]}`} />)}
          </ul>
        </section>
      )}
    </>
  );
};
