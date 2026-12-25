import * as Dialog from '@radix-ui/react-dialog';
import { ChevronDown, SlidersHorizontal, X } from 'lucide-react';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { MusicSettingsChanges, MusicState } from '@runge-bot/contracts/music';
import { DocsLink } from '../../docs/DocsLink';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { Field, Input } from '../../ui/form';
import { Switch } from '../../ui/Switch';
import { MAX_COOLDOWN, MAX_QUEUE, minutesToSeconds, secondsToMinutes } from './music';
import { MusicCommands } from './MusicCommands';
import { RolesButton, RolesLine } from './Roles';
import { useMusicWrite } from './useMusic';

const rowClass = 'flex items-center justify-between gap-6 border-b border-line py-2';

/** A number that is saved when the person leaves it, or with Enter. What the server refuses goes back to what it was. */
const NumberRow = ({ label, hint, value, min, max, step = 1, placeholder, onSave }: {
  label: string; hint?: string; value: string; min: number; max: number; step?: number | 'any'; placeholder?: string;
  onSave: (value: string) => Promise<boolean>;
}) => {
  const id = useId();
  const [typed, setTyped] = useState<string>();
  const save = async () => {
    if (typed !== undefined && typed !== value) await onSave(typed);
    setTyped(undefined);
  };
  return (
    <div className={rowClass}>
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm text-fg">{label}</label>
        {hint && <p id={`${id}-hint`} className="m-0 text-xs text-fg-muted">{hint}</p>}
      </div>
      <Input
        id={id} type="number" min={min} max={max} step={step} placeholder={placeholder} aria-describedby={hint ? `${id}-hint` : undefined}
        className="w-28 shrink-0 text-center" value={typed ?? value} onChange={(event) => setTyped(event.target.value)}
        onBlur={() => void save()} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }}
      />
    </div>
  );
};

/** Google's own guide: the key is not needed, so the documentation of RungeBot does not talk about it. */
const YOUTUBE_KEY_HELP = 'https://developers.google.com/youtube/v3/getting-started';

/** The channel's own YouTube key, to search songs with its official search: it can be replaced or removed, never read back. */
const YoutubeKey = ({ hasKey }: { hasKey: boolean }) => {
  const { t } = useTranslation();
  const id = useId();
  const { send, pending } = useMusicWrite();
  const [key, setKey] = useState('');
  const path = ['providers', 'youtube', 'key'];
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void send('PUT', path, { key: key.trim() }, t('music.search.saved')).then((done) => { if (done) setKey(''); });
  };
  return (
    <form className="flex flex-col gap-2.5" onSubmit={submit} aria-label={t('music.search.title')}>
      <Field label={t('music.search.key')} htmlFor={`${id}-key`} hint={<>{t(hasKey ? 'music.search.on' : 'music.search.off')} <a href={YOUTUBE_KEY_HELP} target="_blank" rel="noreferrer">{t('music.search.how')}</a></>}>
        <Input id={`${id}-key`} type="password" autoComplete="off" maxLength={200} placeholder={t(hasKey ? 'music.search.stored' : 'music.search.placeholder')} value={key} onChange={(event) => setKey(event.target.value)} />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!key.trim() || pending}>{t('common.save')}</Button>
        {hasKey && <Button variant="ghost" size="sm" disabled={pending} onClick={() => void send('DELETE', path, undefined, t('music.search.removed'))}>{t('music.search.remove')}</Button>}
      </div>
    </form>
  );
};

/** What few channels need: closed until asked for. */
const MoreOptions = ({ state }: { state: MusicState }) => {
  const { t } = useTranslation();
  const id = useId();
  const { saveSettings, pending } = useMusicWrite();
  const { cooldownSeconds, exemptRoles, maxDurationSeconds, playlistOnly, separateSource } = state.settings;
  const exempt = t('music.limits.exempt');
  const [exemptOpen, setExemptOpen] = useState(false);
  const save = (changes: MusicSettingsChanges, done?: string) => saveSettings(changes, done);
  return (
    <div className="flex flex-col gap-5">
      <div>
        <NumberRow label={t('music.limits.duration')} hint={t('music.limits.durationHint')} value={secondsToMinutes(maxDurationSeconds)} min={0.5} max={1440} step="any" placeholder={t('music.limits.anyDuration')}
          onSave={(minutes) => save({ maxDurationSeconds: minutesToSeconds(minutes) }, t('music.toast.saved'))} />
        <NumberRow label={t('music.limits.cooldown')} hint={t('music.limits.cooldownHint')} value={String(cooldownSeconds)} min={0} max={MAX_COOLDOWN}
          onSave={(seconds) => save({ cooldownSeconds: Number(seconds) }, t('music.toast.saved'))} />
        <div className="border-b border-line py-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-sm text-fg">{exempt}</span>
              <span className="text-xs text-fg-muted">{t('music.limits.exemptHint')}</span>
            </div>
            <RolesButton label={exempt} roles={exemptRoles} open={exemptOpen} controls={`${id}-exempt`} onOpenChange={setExemptOpen} />
          </div>
          <RolesLine id={`${id}-exempt`} legend={exempt} roles={exemptRoles} open={exemptOpen} onSave={(roles) => save({ exemptRoles: roles as MusicSettingsChanges['exemptRoles'] })} />
        </div>
      </div>
      <Switch id={`${id}-only`} label={t('music.playlist.only')} hint={t('music.playlist.onlyHint')} checked={playlistOnly} disabled={pending} onCheckedChange={(checked) => void save({ playlistOnly: checked })} />
      <div className="flex flex-col gap-1.5">
        <Switch id={`${id}-separate`} label={t('music.separate.enabled')} hint={t('music.separate.hint')} checked={separateSource} disabled={pending}
          onCheckedChange={(checked) => void save({ separateSource: checked }, t(checked ? 'music.toast.separate' : 'music.toast.together'))} />
        {separateSource && <p className="m-0 text-xs leading-relaxed text-fg-soft">{t('music.separate.next')}</p>}
        <DocsLink href="/docs/music#separate-sound">{t('music.separate.how')}</DocsLink>
      </div>
      <YoutubeKey hasKey={state.providers.some((provider) => provider.hasKey)} />
    </div>
  );
};

const Group = ({ title, children }: { title: string; children: ReactNode }) => {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h3 id={id} className="m-0 pb-1 text-[13px] font-semibold text-fg-muted">{title}</h3>
      {children}
    </section>
  );
};

/**
 * The settings of the music, in a panel at the side. Everything is saved as it is changed. While the guide shows
 * something in it (`guided`), it stays open and the rest of the page keeps answering, the guide's text among it.
 */
export const MusicSettings = ({ state, open, guided, onOpenChange }: {
  state: MusicState;
  open: boolean;
  guided: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const { t } = useTranslation();
  const id = useId();
  const { saveSettings } = useMusicWrite();
  const { userLimit, queueLimit } = state.settings;
  const [moreOpen, setMoreOpen] = useState(false);
  const stay = (event: Event) => { if (guided) event.preventDefault(); };
  return (
    <Dialog.Root open={open} modal={!guided} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild><Button variant="secondary"><SlidersHorizontal aria-hidden />{t('music.settings')}</Button></Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60" />
        <Dialog.Content
          aria-describedby={undefined} onInteractOutside={stay} onOpenAutoFocus={stay}
          onEscapeKeyDown={(event) => {
            stay(event);
            // Leaving a number saves it.
            if (!guided && document.activeElement instanceof HTMLElement) document.activeElement.blur();
          }}
          className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[760px] flex-col gap-5 overflow-y-auto overscroll-contain border-l border-line bg-surface px-5 py-6 shadow-pop outline-none sm:px-7"
        >
          <div className="flex items-center justify-between gap-3">
            <Dialog.Title className="m-0 text-xl font-bold text-fg">{t('music.settings')}</Dialog.Title>
            <Dialog.Close asChild><Button variant="ghost" size="iconSm" aria-label={t('common.close')}><X aria-hidden /></Button></Dialog.Close>
          </div>
          <MusicCommands state={state} />
          <Group title={t('music.limits.title')}>
            <NumberRow label={t('music.limits.user')} value={String(userLimit)} min={1} max={MAX_QUEUE} onSave={(value) => saveSettings({ userLimit: Number(value) }, t('music.toast.saved'))} />
            <NumberRow label={t('music.limits.queue')} value={String(queueLimit)} min={1} max={MAX_QUEUE} onSave={(value) => saveSettings({ queueLimit: Number(value) }, t('music.toast.saved'))} />
          </Group>
          <div className="flex flex-col gap-4">
            <button type="button" aria-expanded={moreOpen} aria-controls={`${id}-more`} onClick={() => setMoreOpen(!moreOpen)}
              className="flex cursor-pointer items-center justify-between gap-3 rounded-md border-0 bg-transparent p-0 text-left text-sm font-medium text-fg-soft hover:text-fg">
              {t('music.more')}<ChevronDown aria-hidden className={cn('size-4 transition-transform', moreOpen && 'rotate-180')} />
            </button>
            <div id={`${id}-more`} hidden={!moreOpen}><MoreOptions state={state} /></div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
