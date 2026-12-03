import tmi from 'tmi.js';

import { storeVipRequest } from '../db/vipdb';
import { getBroadcastTokens } from '../services/twitch/auth';
import { getUserIdByUsername } from '../services/twitch/user';
import { giveVip, removeVip } from '../services/twitch/vip';
import logger from '../utils/logger';
import {
  LOTTERY_ALREADY_JOINED,
  LOTTERY_JOIN_SUCCESS,
  LOTTERY_PAUSED,
  STRING_PARAM,
  VIP_REQUEST_ACTION_ERROR,
  VIP_REQUEST_ACTION_SUCCESS,
} from '../configuration/chat';
import lottery from '../services/Lottery';
import { normalizeTwitchUsername } from '../utils/twitchUsername';

const BROADCAST_USERNAME = process.env.BROADCAST_USERNAME || '';

export const twoWeeksVipRequest = async (chat: tmi.Client, userName?: string) => {
  const username = normalizeTwitchUsername(userName || '');
  if (!username) {
    chat.say(BROADCAST_USERNAME, 'Necesito un usuario válido para solicitar el VIP. Podés usarlo con o sin @.');
    return;
  }
  try {
    let vipDone = false;
    let vipStored = false;

    const tokens = await getBroadcastTokens({ avoidLogin: true });
    const userId = tokens
      ? await getUserIdByUsername(tokens.access_token, username)
      : null;

    try {
      if (!tokens || !userId) throw new Error();

      const expirationTimestamp = Date.now() + 2 * 7 * 24 * 60 * 60 * 1000; // 2 weeks
      await giveVip(tokens.access_token, userId);
      vipDone = true;
      await storeVipRequest(BROADCAST_USERNAME, userId, username, expirationTimestamp);
      vipStored = true;
      const successMessage = VIP_REQUEST_ACTION_SUCCESS
        .replace(STRING_PARAM, username);
      chat.say(BROADCAST_USERNAME, successMessage);

      logger.info(successMessage);
    } catch {
      if (vipDone && !vipStored && tokens && userId) {
        try {
          await removeVip(tokens.access_token, userId);
        } catch (rollbackError) {
          logger.error('Failed to roll back a Twitch VIP assignment.', rollbackError);
        }
      }
      const errorMessage = VIP_REQUEST_ACTION_ERROR
        .replace(STRING_PARAM, username);
      chat.say(BROADCAST_USERNAME, errorMessage);

      logger.error(errorMessage);
    }
  } catch {
    const errorMessage = VIP_REQUEST_ACTION_ERROR
      .replace(STRING_PARAM, username);
    chat.say(BROADCAST_USERNAME, errorMessage);

    logger.error(errorMessage);
  }
};

export const joinLottery = async (chat: tmi.Client, userName: string) => {
  const joined = lottery.join(userName, () => {
    chat.say(BROADCAST_USERNAME, LOTTERY_PAUSED);
  });

  if (joined) {
    chat.say(BROADCAST_USERNAME, LOTTERY_JOIN_SUCCESS.replace('__PARAM__', userName));
    return;
  }

  if (lottery.isJoined(userName)) {
    chat.say(BROADCAST_USERNAME, LOTTERY_ALREADY_JOINED.replace('__PARAM__', userName));
  }
};
