import axios from 'axios';
import logger from '../../utils/logger';
import { BASE_URL } from '../../configuration/constants';
import { normalizeTwitchUsername } from '../../utils/twitchUsername';

const CLIENT_ID = process.env.CLIENT_ID || '';
const BROADCAST_ACCOUNT_ID = process.env.BROADCAST_ACCOUNT_ID || '';

type User = {
  id: string;
  login: string;
  display_name: string;
};

export const getUserIdByUsername = async (
  accessToken: string,
  username: string,
): Promise<string | null> => {
  const normalizedUsername = normalizeTwitchUsername(username);
  if (!normalizedUsername) throw new Error('Invalid Twitch username.');

  try {
    logger.info(`Fetching Twitch user ID for ${normalizedUsername}...`);
    const response = await axios.get<{ data: User[] }>(
      `${BASE_URL}/helix/users`,
      {
        params: { login: normalizedUsername },
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Client-Id': CLIENT_ID,
        },
      },
    );

    const user = response.data.data[0];
    if (!user) {
      logger.warn(`No Twitch user found for ${normalizedUsername}.`);
      return null;
    }

    logger.info(`Twitch user ID resolved for ${normalizedUsername}.`);
    return user.id;
  } catch (error) {
    logger.error(`Error fetching Twitch user ID for ${normalizedUsername}.`);
    throw error;
  }
};

export const isFollower = async (
  accessToken: string,
  fromUserId: string,
): Promise<boolean> => {
  try {
    logger.info(`Checking if user ${fromUserId} is follower using new endpoint`);
    const response = await axios.get<{ data: any[] }>(
      `${BASE_URL}/helix/channels/followers`,
      {
        params: {
          broadcaster_id: BROADCAST_ACCOUNT_ID,
          user_id: fromUserId,
        },
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Client-Id': CLIENT_ID,
        },
      },
    );

    const isFollowing = response.data.data.length > 0;
    return isFollowing;
  } catch (error) {
    logger.error(`Error checking if user ${fromUserId} is follower: ${error}`);
    throw error;
  }
};
