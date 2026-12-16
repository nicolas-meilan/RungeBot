import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { currentLanguage, type Language } from '../../i18n';
import { LanguageSelect } from '../../i18n/LanguageSelect';
import { Button } from '../../ui/Button';
import { Input } from '../../ui/form';
import { TwitchIcon } from '../../ui/TwitchButton';
import { aliasLabel, allowedRolesLabel } from './commandForm';
import { TWITCH_PRESET_GROUPS, twitchPresets, type TwitchPreset, type TwitchPresetGroup } from './twitchPresets';

/** Text to search in: without accents or capitals. */
const plain = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** Opens the ready-made Twitch commands; picking one gives it to the editor, which fills its form. */
export const TwitchPresetPicker = ({ onPick }: { onPick: (preset: TwitchPreset) => void }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  // The language of the commands only: the panel keeps its own.
  const [language, setLanguage] = useState<Language>(currentLanguage);
  const [group, setGroup] = useState<TwitchPresetGroup | 'all'>('all');
  const [search, setSearch] = useState('');
  const wanted = plain(search.trim().replace(/^!/, ''));
  const presets = twitchPresets(language).filter((preset) => (
    (group === 'all' || preset.group === group)
    && plain(`${preset.command.aliases.join(' ')} ${preset.command.description}`).includes(wanted)
  ));

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          className="relative flex w-full cursor-pointer flex-wrap items-center gap-4 overflow-hidden rounded-2xl border-0 bg-twitch p-5 text-left text-white shadow-[0_18px_44px_-18px] shadow-twitch/70 transition-[background-color,transform] duration-150 hover:-translate-y-0.5 hover:bg-twitch-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white motion-reduce:transition-none"
        >
          <TwitchIcon className="pointer-events-none absolute -top-7 -right-4 size-44 rotate-12 opacity-15" />
          <span className="relative grid size-13 shrink-0 place-items-center rounded-xl bg-white text-twitch"><TwitchIcon className="size-7" /></span>
          <span className="relative flex min-w-0 flex-[1_1_14rem] flex-col gap-1">
            <span className="text-lg leading-tight font-bold">{t('twitchPresets.title')}</span>
            <span className="text-sm">{t('twitchPresets.description')}</span>
          </span>
          <span className="relative rounded-lg bg-white px-4 py-2.5 text-center text-sm font-semibold text-twitch-hover max-sm:w-full">{t('twitchPresets.open')}</span>
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/65 backdrop-blur-sm" style={{ zIndex: 999 }} />
        <Dialog.Content
          className="fixed top-1/2 left-1/2 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-pop outline-none"
          style={{ zIndex: 1000 }}
        >
          <div className="flex flex-col gap-4 border-b border-line p-5">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-twitch text-white"><TwitchIcon className="size-5" /></span>
              <div className="min-w-0 flex-1">
                <Dialog.Title className="m-0 text-lg font-bold text-fg">{t('twitchPresets.dialogTitle')}</Dialog.Title>
                <Dialog.Description className="mt-0.5 mb-0 text-sm text-fg-muted">{t('twitchPresets.dialogDescription')}</Dialog.Description>
              </div>
              <Dialog.Close asChild><Button variant="ghost" size="iconSm" aria-label={t('common.close')}><X aria-hidden /></Button></Dialog.Close>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-[1_1_14rem]">
                <Input
                  type="search"
                  aria-label={t('twitchPresets.search')}
                  placeholder={t('twitchPresets.searchPlaceholder')}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
              <LanguageSelect value={language} onValueChange={setLanguage} ariaLabel={t('twitchPresets.language')} className="w-40" />
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label={t('twitchPresets.groupsLabel')}>
              {(['all', ...TWITCH_PRESET_GROUPS] as const).map((each) => (
                <Button
                  key={each}
                  size="sm"
                  variant={group === each ? 'twitch' : 'secondary'}
                  className="rounded-full"
                  aria-pressed={group === each}
                  onClick={() => setGroup(each)}
                >
                  {t(`twitchPresets.groups.${each}`)}
                </Button>
              ))}
            </div>
          </div>
          {presets.length === 0 ? <p className="m-0 p-5 text-sm text-fg-muted">{t('twitchPresets.none')}</p> : (
            <ul className="m-0 grid list-none auto-rows-max gap-2.5 overflow-y-auto p-5 sm:grid-cols-2">
              {presets.map((preset) => (
                <li key={preset.id} className="flex min-w-0">
                  <button
                    type="button"
                    className="flex w-full min-w-0 cursor-pointer flex-col gap-1 rounded-xl border border-line-strong bg-raised p-3.5 text-left transition-colors hover:border-twitch hover:bg-active focus-visible:outline-2 focus-visible:outline-accent"
                    onClick={() => {
                      setOpen(false);
                      onPick(preset);
                    }}
                  >
                    <span className="font-mono text-sm font-semibold break-words text-accent">{preset.command.aliases.map(aliasLabel).join(' ')}</span>
                    <span className="text-sm text-fg-soft" lang={language}>{preset.command.description}</span>
                    <span className="text-xs text-fg-muted">
                      {allowedRolesLabel(preset.command.allowedRoles ?? [])}
                      {preset.subcommands.length > 0 && ` · ${t('twitchPresets.includes', { names: preset.subcommands.map(({ aliases }) => aliasLabel(aliases[0]!)).join(', ') })}`}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
