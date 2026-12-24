import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { MusicCommand, MusicShortcut, MusicState } from '@runge-bot/contracts/music';
import { cn } from '../../ui/cn';
import { Select } from '../../ui/Select';
import { Toggle } from '../../ui/Switch';
import { allowedRolesLabel } from '../commands/commandForm';
import type { en } from '../../i18n/en';
import { levelOf, MUSIC_COMMAND, MUSIC_SHORTCUT_TARGETS, ROLE_LEVELS, type RoleLevel } from './music';
import { NameTakenNotice } from './NameTakenNotice';
import { useMusicWrite } from './useMusic';

type CommandName = keyof typeof en.music.commands.does;

/** What the chat asks for, and what handles the music. */
const VIEWER_COMMANDS: readonly string[] = ['request', 'current', 'next', 'list', 'playlist'];
const CUSTOM = 'custom';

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
  const level = levelOf(allowedRoles);
  const save = (changes: Partial<MusicCommand>) => void send('PUT', ['commands', name], { enabled, allowedRoles, ...changes }, t('music.toast.saved'));
  return (
    <li className="flex items-center gap-3 py-1.5" data-first-create={guideTarget}>
      <div className={cn('min-w-0 flex-1', !enabled && 'opacity-60')}>
        <p className="m-0 text-sm font-medium text-fg">{t(`music.commands.does.${name as CommandName}`)}</p>
        <div className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1">
          <code className="font-mono text-xs whitespace-nowrap text-accent">{written}</code>
          {shortcuts.map((shortcut) => <ShortcutChip key={shortcut.name} shortcut={shortcut} target={written} />)}
        </div>
      </div>
      <Select
        id={`${id}-who`} aria-label={t('music.commands.who', { command: written })} disabled={pending} value={level ?? CUSTOM}
        className="h-8 w-auto max-w-[9.5rem] shrink-0 gap-1 border-transparent bg-transparent px-2 text-[13px] text-fg-muted hover:text-fg"
        onValueChange={(value) => { if (value !== CUSTOM) save({ allowedRoles: [...ROLE_LEVELS[value as RoleLevel]] }); }}
        options={[
          // Chosen somewhere else, or before: it stays until another one is picked.
          ...(level ? [] : [{ value: CUSTOM, label: allowedRolesLabel(allowedRoles) }]),
          ...(Object.keys(ROLE_LEVELS) as RoleLevel[]).map((value) => ({ value, label: t(`music.commands.levels.${value}`) })),
        ]}
      />
      <Toggle soft aria-label={written} checked={enabled} disabled={pending} onCheckedChange={(checked) => save({ enabled: checked })} />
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
