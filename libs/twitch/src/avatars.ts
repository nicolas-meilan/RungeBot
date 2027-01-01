import axios from 'axios';
import { getAppConfig } from '@runge-bot/config/appConfig';
import { BASE_URL } from '@runge-bot/core/configuration/constants';
import logger from '@runge-bot/core/utils/logger';

const REQUEST_TIMEOUT_MS = 10_000;
/** The most Twitch gives at once. */
export const MAX_AVATARS = 100;

interface UsersAnswer {
  data: { id: string; profile_image_url?: string }[];
}

/**
 * The avatars of up to MAX_AVATARS accounts by their Twitch ID (GET /helix/users, any token): null for the ones Twitch
 * does not know. Undefined when it cannot be asked now; never rejects.
 */
export const fetchAvatars = async (twitchIds: readonly string[], accessToken: string): Promise<Map<string, string | null> | undefined> => {
  const ids = twitchIds.slice(0, MAX_AVATARS);
  try {
    const { data } = await axios.get<UsersAnswer>(`${BASE_URL}/helix/users?${new URLSearchParams(ids.map((id) => ['id', id])).toString()}`, {
      headers: { 'Client-ID': getAppConfig().twitch.clientId, Authorization: `Bearer ${accessToken}` },
      timeout: REQUEST_TIMEOUT_MS,
    });
    const found = new Map(data.data.map(({ id, profile_image_url: url }) => [id, url]));
    return new Map(ids.map((id) => {
      const url = found.get(id);
      return [id, url?.startsWith('https://') ? url : null];
    }));
  } catch (error) {
    logger.warn(`Could not read avatars${axios.isAxiosError(error) && error.response ? ` (error ${error.response.status})` : ''}.`);
    return undefined;
  }
};

/** The biggest profile picture that is read. */
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

/**
 * The avatars of those accounts as data URLs, by Twitch ID, so the panel can draw them in an image it saves.
 * The ones that cannot be read are left out; never rejects.
 */
export const fetchAvatarImages = async (twitchIds: readonly string[], accessToken: string): Promise<Record<string, string>> => {
  const urls = twitchIds.length ? await fetchAvatars(twitchIds, accessToken) : undefined;
  const images = await Promise.all([...urls ?? []].map(async ([id, url]) => {
    if (!url) return [];
    try {
      const { data, headers } = await axios.get<ArrayBuffer>(url, {
        responseType: 'arraybuffer', timeout: REQUEST_TIMEOUT_MS, maxContentLength: MAX_IMAGE_BYTES,
      });
      const type = String(headers['content-type'] ?? '');
      return type.startsWith('image/') ? [[id, `data:${type};base64,${Buffer.from(data).toString('base64')}`]] : [];
    } catch {
      return [];
    }
  }));
  return Object.fromEntries(images.flat());
};
