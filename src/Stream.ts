import axios from 'axios';
import logger from './utils/logger';
import { BASE_URL } from './configuration/constants';
import { getBroadcastTokens, getBotTokens } from './services/twitch/auth';
import { getBroadcasterAccount } from './services/twitch/accounts';
import { getAppConfig } from './config/appConfig';

class Stream {
  static shared = new Stream();
  static offlineImage = 'https://static-cdn.jtvnw.net/jtv_user_pictures/82ffab06-9c72-4a6f-b12c-101a0b2dec59-channel_offline_image-1920x1080.png';
  isOnline: boolean = false;

  private constructor() {}

  async fetchStreamOnline() {
    const tokens = await getBroadcastTokens({ avoidLogin: true });

    if (!tokens) return;

    logger.info('Validating stream status...');

    try {
      const broadcasterAccountId = getBroadcasterAccount()?.twitchId;
      if (!broadcasterAccountId) throw new Error('The broadcaster account ID is unavailable.');
      const response = await axios.get<{
        data: { started_at: string }[];
      }>(`${BASE_URL}/helix/streams?user_id=${broadcasterAccountId}`, {
        headers: {
          'Client-ID': getAppConfig().twitch.clientId,
          'Authorization': `Bearer ${tokens.access_token}`,
        },
      });

      this.isOnline = !!response.data.data.length;

      return this.isOnline;
    } catch {
      logger.error('Error validating stream status');
      throw new Error('Error validating stream status');
    }
  }

  async initialize() {
    try {
      await getBroadcastTokens();
      await getBotTokens();
      await Stream.shared.fetchStreamOnline();
    } catch {/* empty */}
  }
}

export default Stream;
