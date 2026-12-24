import { Copyright } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCurrentChannel } from '../../channel/currentChannel';
import { GuideLink } from '../../docs/GuideLink';
import { cn } from '../../ui/cn';
import { PageHeader } from '../../ui/layout';
import { ErrorMessage } from '../../ui/messages';
import { FormSkeleton } from '../../ui/Skeleton';
import { Toggle } from '../../ui/Switch';
import { FirstCreateCoach, GuideHelpButton, useFirstCreateGuide } from '../FirstCreateGuide';
import { MUSIC_COMMAND } from './music';
import { MusicPlayer } from './MusicPlayer';
import { MusicSettings } from './MusicSettings';
import { MusicSongs } from './MusicSongs';
import { NameTakenNotice } from './NameTakenNotice';
import { useMusicState, useMusicWrite } from './useMusic';

/** The steps of the guide that are in the settings. */
const SETTINGS_STEPS: readonly string[] = ['commands', 'key'];

/** Song requests: what plays, the queue, and the playlist, which moderators handle too, and the settings, only the broadcaster's. */
export const MusicPage = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const isBroadcaster = channel.access === 'broadcaster';
  const music = useMusicState();
  const { saveSettings, pending } = useMusicWrite();
  const state = music.data;
  const guide = useFirstCreateGuide(channel.id, 'music');
  const [sourceOpen, setSourceOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // The guide opens what each step points at.
  const showStep = useCallback((step: string) => {
    setSettingsOpen(SETTINGS_STEPS.includes(step));
    setMoreOpen(step === 'key');
  }, []);
  const endGuide = (end: () => void) => () => {
    setSettingsOpen(false);
    setMoreOpen(false);
    end();
  };
  // The first visit to a music that is off starts the guide, unless it was skipped or finished before.
  const startsGuide = isBroadcaster && state?.settings.enabled === false;
  useEffect(() => {
    if (startsGuide && !guide.active) guide.begin();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the page loads: not again after it is closed.
  }, [startsGuide]);
  const guided = isBroadcaster && !!state && guide.active;
  return (
    <>
      <PageHeader
        title={t('music.title')}
        titleAside={state && isBroadcaster && (
          <label data-first-create="music-enable" className="flex cursor-pointer items-center gap-3 text-[13px] text-fg-muted">
            <Toggle
              aria-label={t('music.enabled')} checked={state.settings.enabled} disabled={pending || (state.nameTaken && !state.settings.enabled)}
              onCheckedChange={(enabled) => void saveSettings({ enabled }, t(enabled ? 'music.toast.on' : 'music.toast.off'))}
            />
            {t(state.settings.enabled ? 'music.on' : 'music.off')}
          </label>
        )}
        actions={<>
          {isBroadcaster && <GuideHelpButton channelId={channel.id} resource="music" />}
          {isBroadcaster && state && (
            <MusicSettings state={state} open={settingsOpen} moreOpen={moreOpen} guided={guided} onMoreOpenChange={setMoreOpen}
              onOpenChange={(open) => { if (!guided) setSettingsOpen(open); }} />
          )}
          <GuideLink page="music" />
        </>}
      />
      {music.isPending && <FormSkeleton fields={4} />}
      <ErrorMessage error={music.error} />
      {state && (
        <div className="@container flex flex-col gap-5">
          {isBroadcaster && state.nameTaken && <NameTakenNotice name={MUSIC_COMMAND.slice(1)} title={t('music.nameTaken.title')}>{t('music.nameTaken.text', { name: MUSIC_COMMAND })}</NameTakenNotice>}
          {/* Without the canvas (moderators) the player is short: one under the other. */}
          <div className={cn('grid gap-5', isBroadcaster && '@min-[820px]:grid-cols-[minmax(0,1fr)_340px]')}>
            <MusicPlayer state={state} onSourceOpenChange={isBroadcaster ? setSourceOpen : undefined} />
            <MusicSongs state={state} isBroadcaster={isBroadcaster} />
          </div>
          <p role="note" className="m-0 flex items-start gap-2 text-xs text-fg-muted">
            <Copyright aria-hidden className="mt-px size-3.5 shrink-0" />{t('music.copyright')}
          </p>
        </div>
      )}
      <FirstCreateCoach resource="music" active={guided && !sourceOpen} again={guide.again} onStep={showStep} onClose={endGuide(guide.dismiss)} onFinish={endGuide(guide.complete)} />
    </>
  );
};
