import { Download } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { musicPlaylistSchema } from '@runge-bot/contracts/music';
import { useCurrentChannel } from '../../channel/currentChannel';
import { Button } from '../../ui/Button';
import { saveFile } from '../exportArchive';
import { channelPath, useChannelQuery } from '../resources';

/** Saves the playlist, alone, as an export file: Export & import adds its songs to a channel. Nothing without songs. */
export const ExportPlaylist = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const { data: playlist = [] } = useChannelQuery(channel.id, 'music', channelPath(channel.id, 'music', 'playlist'), musicPlaylistSchema);
  if (!playlist.length) return null;
  const save = () => {
    const songs = playlist.map(({ provider, trackId, title, artist }) => ({ provider, trackId, title, artist }));
    const data = { music: { commands: [], disabledShortcuts: [], playlist: songs } };
    saveFile(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), 'runge-bot-playlist.json');
  };
  return <Button variant="ghost" size="sm" className="-mt-2 -ml-3 self-start" onClick={save}><Download aria-hidden />{t('music.playlist.export')}</Button>;
};
