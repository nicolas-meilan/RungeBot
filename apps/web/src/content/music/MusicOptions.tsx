import { AudioLines, Gauge, ListMusic, Search } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { MusicSettingsChanges, MusicState } from '@runge-bot/contracts/music';
import { DocsLink } from '../../docs/DocsLink';
import { Button } from '../../ui/Button';
import { Field, FormActions, FormRow, Input } from '../../ui/form';
import { Select } from '../../ui/Select';
import { Switch } from '../../ui/Switch';
import { UnsavedChangesGuard } from '../../ui/UnsavedChangesGuard';
import { ConnectionStatus } from '../overlay/ConnectionStatus';
import { roleLabel } from '../commands/commandForm';
import { MAX_QUEUE, toLimits, toLimitsForm, type LimitsForm } from './music';
import { MusicSection } from './MusicSection';
import { useMusicWrite } from './useMusic';

const NO_ROLE = 'none';

export const MusicLimitsSection = ({ state }: { state: MusicState }) => {
  const { t } = useTranslation();
  const id = useId();
  const { saveSettings, pending } = useMusicWrite();
  const saved = toLimitsForm(state.settings);
  const [changes, setChanges] = useState<Partial<LimitsForm>>({});
  const form = { ...saved, ...changes };
  const dirty = (Object.keys(saved) as (keyof LimitsForm)[]).some((key) => form[key] !== saved[key]);
  const set = (change: Partial<LimitsForm>) => setChanges({ ...changes, ...change });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void saveSettings(toLimits(form) as MusicSettingsChanges, t('music.toast.saved')).then((done) => { if (done) setChanges({}); });
  };
  return (
    <MusicSection id="music-limits-title" title={t('music.limits.title')} icon={<Gauge aria-hidden />} description={t('music.limits.description')}>
      <UnsavedChangesGuard dirty={dirty} />
      <form className="flex flex-col gap-4" onSubmit={submit} aria-labelledby="music-limits-title">
        <FormRow>
          <Field label={t('music.limits.user')} htmlFor={`${id}-user`}>
            <Input id={`${id}-user`} type="number" min={1} max={MAX_QUEUE} step={1} required value={form.userLimit} onChange={(event) => set({ userLimit: event.target.value })} />
          </Field>
          <Field label={t('music.limits.queue')} htmlFor={`${id}-queue`}>
            <Input id={`${id}-queue`} type="number" min={1} max={MAX_QUEUE} step={1} required value={form.queueLimit} onChange={(event) => set({ queueLimit: event.target.value })} />
          </Field>
          <Field label={t('music.limits.exempt')} htmlFor={`${id}-exempt`} hint={t('music.limits.exemptHint')}>
            <Select id={`${id}-exempt`} value={form.exemptRole || NO_ROLE} onValueChange={(value) => set({ exemptRole: value === NO_ROLE ? '' : value })}
              options={[{ value: NO_ROLE, label: t('music.limits.nobody') }, ...['SUBSCRIPTOR', 'VIP'].map((role) => ({ value: role, label: roleLabel(role) }))]} />
          </Field>
          <Field label={t('music.limits.duration')} htmlFor={`${id}-duration`} hint={t('music.limits.durationHint')}>
            <Input id={`${id}-duration`} type="number" min={0.5} max={1440} step="any" placeholder={t('music.limits.anyDuration')} value={form.maxMinutes} onChange={(event) => set({ maxMinutes: event.target.value })} />
          </Field>
        </FormRow>
        <FormActions><Button type="submit" variant="primary" disabled={!dirty || pending}>{t('common.save')}</Button></FormActions>
      </form>
    </MusicSection>
  );
};

/** How the playlist fits with what the chat asks for; its songs are beside the queue. */
export const MusicPlaylistSection = ({ state }: { state: MusicState }) => {
  const { t } = useTranslation();
  const id = useId();
  const { saveSettings, pending } = useMusicWrite();
  const { playlistEnabled, playlistOnly } = state.settings;
  return (
    <MusicSection id="music-playlist-options-title" title={t('music.playlist.optionsTitle')} icon={<ListMusic aria-hidden />} description={t('music.playlist.optionsDescription')}>
      <Switch id={`${id}-enabled`} label={t('music.playlist.enabled')} checked={playlistEnabled} disabled={pending}
        onCheckedChange={(checked) => void saveSettings({ playlistEnabled: checked }, t('music.toast.saved'))} />
      <Switch id={`${id}-only`} label={t('music.playlist.only')} hint={t('music.playlist.onlyHint')} checked={playlistOnly} disabled={pending}
        onCheckedChange={(checked) => void saveSettings({ playlistOnly: checked }, t('music.toast.saved'))} />
    </MusicSection>
  );
};

/** An optional second source with only the music, to handle its sound apart from the alerts'. */
export const MusicSourceSection = ({ state }: { state: MusicState }) => {
  const { t } = useTranslation();
  const id = useId();
  const { saveSettings, pending } = useMusicWrite();
  const { separateSource } = state.settings;
  return (
    <MusicSection id="music-separate-title" title={t('music.separate.title')} icon={<AudioLines aria-hidden />} description={t('music.separate.description')}>
      <Switch id={`${id}-separate`} label={t('music.separate.enabled')} hint={t('music.separate.hint')} checked={separateSource} disabled={pending}
        onCheckedChange={(checked) => void saveSettings({ separateSource: checked }, t(checked ? 'music.toast.separate' : 'music.toast.together'))} />
      {separateSource && (
        <div className="flex flex-col gap-2 text-sm text-fg-soft">
          <p className="m-0">{t('music.separate.next')}</p>
          <ConnectionStatus connected={state.playerConnected}>{t(state.playerConnected ? 'music.separate.connected' : 'music.separate.disconnected')}</ConnectionStatus>
        </div>
      )}
      <DocsLink href="/docs/music#separate-sound">{t('music.separate.how')}</DocsLink>
    </MusicSection>
  );
};

/** The channel's own YouTube key, to request songs by name: it can be replaced or removed, never read back. */
export const YoutubeKeySection = ({ hasKey }: { hasKey: boolean }) => {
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
    <MusicSection id="music-search-title" title={t('music.search.title')} icon={<Search aria-hidden />} description={t(hasKey ? 'music.search.on' : 'music.search.off')}>
      <div className="flex flex-col gap-2 text-sm text-fg-soft">
        <p className="m-0">{t('music.search.only')}</p>
        <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5">
          <dt className="text-fg-muted">{t('music.search.withoutKey')}</dt>
          <dd className="m-0"><code className="font-mono text-[13px] break-all">!sr https://youtu.be/dQw4w9WgXcQ</code></dd>
          <dt className="text-fg-muted">{t('music.search.withKey')}</dt>
          <dd className="m-0"><code className="font-mono text-[13px]">!sr never gonna give you up</code></dd>
        </dl>
      </div>
      <form className="flex flex-col gap-4" onSubmit={submit} aria-labelledby="music-search-title" data-first-create="music-key">
        <Field label={t('music.search.key')} htmlFor={`${id}-key`} hint={<>{t('music.search.hint')} <DocsLink href="/docs/music#search">{t('music.search.how')}</DocsLink></>}>
          <Input id={`${id}-key`} type="password" autoComplete="off" maxLength={200} placeholder={t(hasKey ? 'music.search.stored' : 'music.search.placeholder')} value={key} onChange={(event) => setKey(event.target.value)} />
        </Field>
        <FormActions>
          <Button type="submit" variant="primary" disabled={!key.trim() || pending}>{t('common.save')}</Button>
          {hasKey && <Button variant="ghost" disabled={pending} onClick={() => void send('DELETE', path, undefined, t('music.search.removed'))}>{t('music.search.remove')}</Button>}
        </FormActions>
      </form>
    </MusicSection>
  );
};
