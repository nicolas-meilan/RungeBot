import { Copyright, Music } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { overlaySchema } from '@runge-bot/contracts/channels';
import { useCurrentChannel } from '../../channel/currentChannel';
import { GuideLink } from '../../docs/GuideLink';
import { Card, CardHeader } from '../../ui/Card';
import { PageHeader } from '../../ui/layout';
import { ErrorMessage } from '../../ui/messages';
import { FormSkeleton } from '../../ui/Skeleton';
import { Switch } from '../../ui/Switch';
import { FirstCreateCoach, GuideHelpButton, useFirstCreateGuide } from '../FirstCreateGuide';
import { BrowserSource } from '../overlay/BrowserSource';
import { channelPath, useChannelQuery } from '../resources';
import { MUSIC_COMMAND } from './music';
import { MusicCommandsCard } from './MusicCommands';
import { MusicLimitsCard, YoutubeKeyCard } from './MusicOptions';
import { PlayerCard, PlaylistCard, QueueCard } from './MusicPlayer';
import { MusicVideoCard } from './MusicVideo';
import { NameTakenNotice } from './NameTakenNotice';
import { useMusicState, useMusicWrite } from './useMusic';

/** The OBS source is the overlay's, so it is the same dialog. */
const ObsSource = ({ onOpenChange }: { onOpenChange: (open: boolean) => void }) => {
  const id = useId();
  const channel = useCurrentChannel();
  const overlay = useChannelQuery(channel.id, 'overlay', channelPath(channel.id, 'overlay'), overlaySchema);
  return <BrowserSource id={id} channelId={channel.id} url={overlay.data?.url} pending={overlay.isPending} guideTarget="music-source" onOpenChange={onOpenChange} />;
};

/** Song requests. Moderators handle the player, the queue, and the playlist; the broadcaster, everything. */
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
  // The first visit to a music that is off starts the guide, unless it was skipped or finished before.
  const startsGuide = isBroadcaster && state?.settings.enabled === false;
  useEffect(() => {
    if (startsGuide && !guide.active) guide.begin();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the page loads: not again after it is closed.
  }, [startsGuide]);
  return (
    <>
      <PageHeader title={t('music.title')} description={t('music.description')} actions={<>{isBroadcaster && <ObsSource onOpenChange={setSourceOpen} />}<GuideLink page="music" />{isBroadcaster && <GuideHelpButton channelId={channel.id} resource="music" />}</>} />
      {music.isPending && <FormSkeleton fields={4} />}
      <ErrorMessage error={music.error} />
      {state && (
        <div className="grid items-start gap-5 xl:grid-cols-2">
          <Card aria-labelledby="music-requests-title" className="xl:col-span-2">
            <CardHeader id="music-requests-title" title={t('music.requests.title')} icon={<Music aria-hidden />} />
            {isBroadcaster && <div data-first-create="music-enable">
              <Switch
                id={`${id}-enabled`} label={t('music.requests.enabled')} hint={t('music.requests.hint')}
                checked={state.settings.enabled} disabled={pending || (state.nameTaken && !state.settings.enabled)}
                onCheckedChange={(enabled) => void saveSettings({ enabled }, t(enabled ? 'music.toast.on' : 'music.toast.off'))}
              />
            </div>}
            {isBroadcaster && state.nameTaken && <NameTakenNotice name={MUSIC_COMMAND.slice(1)} title={t('music.nameTaken.title')}>{t('music.nameTaken.text', { name: MUSIC_COMMAND })}</NameTakenNotice>}
            <p role="note" className="m-0 flex items-start gap-2.5 text-xs text-fg-muted">
              <Copyright aria-hidden className="mt-px size-3.5 shrink-0" />{t('music.copyright')}
            </p>
          </Card>
          <div className="flex min-w-0 flex-col gap-5">
            <PlayerCard state={state} />
            <QueueCard state={state} searches={hasKey} />
          </div>
          <PlaylistCard state={state} searches={hasKey} isBroadcaster={isBroadcaster} />
          {isBroadcaster && <>
            <MusicVideoCard state={state} />
            <MusicCommandsCard state={state} />
            <MusicLimitsCard state={state} />
            <YoutubeKeyCard hasKey={hasKey} />
          </>}
        </div>
      )}
      <FirstCreateCoach resource="music" active={isBroadcaster && !!state && guide.active && !sourceOpen} again={guide.again} onClose={guide.dismiss} onFinish={guide.complete} />
    </>
  );
};
