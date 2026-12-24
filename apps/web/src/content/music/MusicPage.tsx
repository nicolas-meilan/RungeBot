import { Copyright } from 'lucide-react';
import { useCallback, useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { overlaySchema } from '@runge-bot/contracts/channels';
import { useCurrentChannel } from '../../channel/currentChannel';
import { GuideLink } from '../../docs/GuideLink';
import { cn } from '../../ui/cn';
import { PageHeader } from '../../ui/layout';
import { ErrorMessage } from '../../ui/messages';
import { FormSkeleton } from '../../ui/Skeleton';
import { Switch } from '../../ui/Switch';
import { FirstCreateCoach, GuideHelpButton, useFirstCreateGuide } from '../FirstCreateGuide';
import { BrowserSource } from '../overlay/BrowserSource';
import { channelPath, useChannelQuery } from '../resources';
import { MUSIC_COMMAND } from './music';
import { MusicCommandsSection } from './MusicCommands';
import { MusicLimitsSection, MusicPlaylistSection, MusicSourceSection, YoutubeKeySection } from './MusicOptions';
import { NowPlaying, Playlist, Queue } from './MusicPlayer';
import { MusicVideoSection } from './MusicVideo';
import { NameTakenNotice } from './NameTakenNotice';
import { useMusicState, useMusicWrite } from './useMusic';

/** The OBS source is the overlay's, so it is the same dialog. */
const ObsSource = ({ onOpenChange }: { onOpenChange: (open: boolean) => void }) => {
  const channel = useCurrentChannel();
  const overlay = useChannelQuery(channel.id, 'overlay', channelPath(channel.id, 'overlay'), overlaySchema);
  return <BrowserSource channelId={channel.id} url={overlay.data?.url} pending={overlay.isPending} guideTarget="music-source" onOpenChange={onOpenChange} />;
};

type Tab = 'live' | 'settings';
/** The steps of the guide that are in the settings; the others show with either tab, or in the live one. */
const SETTINGS_STEPS: readonly string[] = ['commands', 'video', 'key'];

const tabClass = (selected: boolean) => cn('rounded-md px-3 py-1.5 text-sm font-medium', selected ? 'bg-active text-fg shadow-card' : 'text-fg-muted hover:text-fg');

/**
 * Song requests: what plays, the queue, and the playlist, which moderators handle too, and the settings, only the
 * broadcaster's. Both tabs stay mounted, so what is not saved yet is not lost by looking at the other.
 */
export const MusicPage = () => {
  const { t } = useTranslation();
  const id = useId();
  const channel = useCurrentChannel();
  const isBroadcaster = channel.access === 'broadcaster';
  const music = useMusicState();
  const { saveSettings, pending } = useMusicWrite();
  const state = music.data;
  const hasKey = !!state?.providers.some((provider) => provider.hasKey);
  const guide = useFirstCreateGuide(channel.id, 'music');
  const [sourceOpen, setSourceOpen] = useState(false);
  const [tab, setTab] = useState<Tab>('live');
  const showStep = useCallback((step: string) => setTab(SETTINGS_STEPS.includes(step) ? 'settings' : 'live'), []);
  // The first visit to a music that is off starts the guide, unless it was skipped or finished before.
  const startsGuide = isBroadcaster && state?.settings.enabled === false;
  useEffect(() => {
    if (startsGuide && !guide.active) guide.begin();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the page loads: not again after it is closed.
  }, [startsGuide]);
  return (
    <>
      <PageHeader
        title={t('music.title')} description={t('music.description')}
        status={state && isBroadcaster && <div data-first-create="music-enable" className="w-fit">
          <Switch
            id={`${id}-enabled`} label={t('music.enabled')} checked={state.settings.enabled} disabled={pending || (state.nameTaken && !state.settings.enabled)}
            onCheckedChange={(enabled) => void saveSettings({ enabled }, t(enabled ? 'music.toast.on' : 'music.toast.off'))}
          />
        </div>}
        actions={<>{isBroadcaster && <ObsSource onOpenChange={setSourceOpen} />}<GuideLink page="music" />{isBroadcaster && <GuideHelpButton channelId={channel.id} resource="music" />}</>}
      />
      {music.isPending && <FormSkeleton fields={4} />}
      <ErrorMessage error={music.error} />
      {state && (
        <div className="flex flex-col gap-4">
          {isBroadcaster && state.nameTaken && <NameTakenNotice name={MUSIC_COMMAND.slice(1)} title={t('music.nameTaken.title')}>{t('music.nameTaken.text', { name: MUSIC_COMMAND })}</NameTakenNotice>}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            {isBroadcaster && (
              <div role="tablist" aria-label={t('music.tabs.label')} className="flex rounded-lg border border-line bg-bg p-1">
                {(['live', 'settings'] as const).map((name) => (
                  <button key={name} type="button" role="tab" id={`${id}-${name}-tab`} aria-controls={`${id}-${name}`} aria-selected={tab === name} className={tabClass(tab === name)} onClick={() => setTab(name)}>
                    {t(`music.tabs.${name}`)}
                  </button>
                ))}
              </div>
            )}
            <p role="note" className="m-0 flex min-w-0 flex-[1_1_20rem] items-start gap-2 text-xs text-fg-muted">
              <Copyright aria-hidden className="mt-px size-3.5 shrink-0" />{t('music.copyright')}
            </p>
          </div>
          <div id={`${id}-live`} {...(isBroadcaster && { role: 'tabpanel', 'aria-labelledby': `${id}-live-tab` })} hidden={tab !== 'live'}>
            <div className="rounded-2xl border border-line bg-surface shadow-card">
              <NowPlaying state={state} />
              <div className="grid divide-y divide-line border-t border-line lg:grid-cols-2 lg:divide-x lg:divide-y-0">
                <Queue state={state} searches={hasKey} />
                <Playlist searches={hasKey} />
              </div>
            </div>
          </div>
          {isBroadcaster && (
            <div id={`${id}-settings`} role="tabpanel" aria-labelledby={`${id}-settings-tab`} hidden={tab !== 'settings'}>
              <div className="rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6">
                <MusicVideoSection state={state} />
                <MusicCommandsSection state={state} />
                <MusicLimitsSection state={state} />
                <MusicPlaylistSection state={state} />
                <YoutubeKeySection hasKey={hasKey} />
                <MusicSourceSection state={state} />
              </div>
            </div>
          )}
        </div>
      )}
      <FirstCreateCoach resource="music" active={isBroadcaster && !!state && guide.active && !sourceOpen} again={guide.again} onStep={showStep} onClose={guide.dismiss} onFinish={guide.complete} />
    </>
  );
};
