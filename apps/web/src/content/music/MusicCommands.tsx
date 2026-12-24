import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MusicCommand, MusicShortcut, MusicState } from '@runge-bot/contracts/music';
import { cn } from '../../ui/cn';
import { Toggle } from '../../ui/Switch';
import type { en } from '../../i18n/en';
import { MUSIC_COMMAND, MUSIC_SHORTCUT_TARGETS } from './music';
import { NameTakenNotice } from './NameTakenNotice';
import { RolesButton, RolesEditor } from './Roles';
import { useMusicWrite } from './useMusic';

type CommandName = keyof typeof en.music.commands.does;

/** What the chat asks for, and what handles the music. */
const VIEWER_COMMANDS: readonly string[] = ['request', 'current', 'next', 'list', 'playlist'];

const ShortcutChip = ({ shortcut: { name, enabled, taken }, target }: { shortcut: MusicShortcut; target: string }) => {
  const { t } = useTranslation();
  const { send, pending } = useMusicWrite();
  const title = taken ? t('music.shortcutTaken.title', { name: `!${name}` }) : t('music.commands.sameAs', { command: target });
  return (
    <button
      type="button" aria-pressed={enabled} aria-label={`!${name}`} title={title} disabled={pending || taken}
      onClick={() => void send('PUT', ['shortcuts', name], { enabled: !enabled }, t('music.toast.saved'))}
      className={cn(
        'h-6 cursor-pointer rounded-md border bg-transparent px-2 font-mono text-xs font-semibold disabled:cursor-default',
        enabled ? 'border-accent/60 text-accent' : 'border-line-strong text-fg-muted line-through',
      )}
    >
      !{name}
    </button>
  );
};

const CommandRow = ({ command, shortcuts, guideTarget }: { command: MusicCommand; shortcuts: MusicShortcut[]; guideTarget?: string }) => {
  const { t } = useTranslation();
  const id = useId();
  const { send, pending } = useMusicWrite();
  const { name, enabled, allowedRoles } = command;
  const written = `${MUSIC_COMMAND} ${name}`;
  const who = t('music.commands.who', { command: written });
  const [open, setOpen] = useState(false);
  const save = (changes: Partial<MusicCommand>) => send('PUT', ['commands', name], { enabled, allowedRoles, ...changes }, t('music.toast.saved'));
  return (
    <li className="py-1.5" data-first-create={guideTarget}>
      <div className="flex items-center gap-3">
        <div className={cn('min-w-0 flex-1', !enabled && 'opacity-60')}>
          <p className="m-0 text-sm font-medium text-fg">{t(`music.commands.does.${name as CommandName}`)}</p>
          <div className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1">
            <code className="font-mono text-xs whitespace-nowrap text-accent">{written}</code>
            {shortcuts.map((shortcut) => <ShortcutChip key={shortcut.name} shortcut={shortcut} target={written} />)}
          </div>
        </div>
        <RolesButton label={who} roles={allowedRoles} open={open} controls={`${id}-who`} onOpenChange={setOpen} />
        <Toggle soft aria-label={written} checked={enabled} disabled={pending} onCheckedChange={(checked) => void save({ enabled: checked })} />
      </div>
      {open && <RolesEditor id={`${id}-who`} legend={who} roles={allowedRoles} onSave={(roles) => save({ allowedRoles: roles })} />}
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
          <h3 id={`${id}-${group}`} className="m-0 pb-1 text-[13px] font-semibold text-fg-muted">{t(`music.commands.${group}`)}</h3>
          <ul className="m-0 list-none p-0">
            {commands.filter(({ name }) => VIEWER_COMMANDS.includes(name) === (group === 'viewers')).map((command) => (
              <CommandRow key={command.name} command={command} shortcuts={shortcuts.filter(({ name }) => MUSIC_SHORTCUT_TARGETS[name] === command.name)}
                guideTarget={command.name === 'request' ? 'music-commands' : undefined} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
};
