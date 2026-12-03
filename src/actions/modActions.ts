import { sendEventLotteryWinner } from '../services/botEvents';
import { getBroadcastTokens } from '../services/twitch/auth';
import lottery from '../services/Lottery';
import {
  ADD_MANUALLY_TO_PLAYERS_QUEUE_KEY,
  CLEAN_PLAYERS_QUEUE_KEY,
  COMMAND_DELIMITER,
  DELETE_PLAYER_FROM_QUEUE_KEY,
  MOVE_PLAYER_FROM_QUEUE_KEY,
  PLAYERS_QUEUE_CLEAN_SUCCESS_MESSAGE,
  PLAYERS_QUEUE_OFF,
  PLAYERS_QUEUE_OFF_MESSAGE,
  PLAYERS_QUEUE_ON,
  PLAYERS_QUEUE_ON_MESSAGE,
  PLAYERS_QUEUE_SUCCESS_MESSAGE,
  STRING_PARAM,
  FULL_TTS_ON_KEY,
  FULL_TTS_OFF_KEY,
  FULL_TTS_DISABLED_MESSAGE,
  FULL_TTS_ENABLED_MESSAGE,
  LOTTERY_START_COMMAND,
  LOTTERY_CLEAN_COMMAND,
  LOTTERY_REMOVE_COMMAND,
  LOTTERY_PAUSE_COMMAND,
  LOTTERY_RESUME_COMMAND,
  LOTTERY_START_SUCCESS,
  LOTTERY_CLEAN_SUCCESS,
  LOTTERY_REMOVE_SUCCESS,
  LOTTERY_REMOVE_FAIL,
  LOTTERY_PAUSED,
  LOTTERY_RESUMED,
  LOTTERY_NO_USERS,
  LOTTERY_START_WINNER,
} from '../configuration/chat';
import { ActionsType } from './type';
import gameQueue from '../services/GameQueue';
import { delay } from '../utils/system';

const BROADCAST_USERNAME = process.env.BROADCAST_USERNAME || '';
const PLAYERS_QUEUE_PRIORITY_KEY = [
  'prioritario',
  'prioridad',
  'priority',
];

const LOTTERY_DELAY = 18000;
const LOTTERY_EVENT_USERS_LENGTH = 30;

let aiFullTtsEnabled = false;

export const toggleAiFullTts = () => {
  aiFullTtsEnabled = !aiFullTtsEnabled;

  return aiFullTtsEnabled;
};

export const isAiFullTtsEnabled = () => aiFullTtsEnabled;

const MOD_ACTIONS: {
  [command: string]: ActionsType;
} = {
  [FULL_TTS_ON_KEY]: ({ chat }) => {
    if (isAiFullTtsEnabled()) return;

    toggleAiFullTts();
    chat.say(BROADCAST_USERNAME, FULL_TTS_ENABLED_MESSAGE);
  },
  [FULL_TTS_OFF_KEY]: ({ chat }) => {
    if (!isAiFullTtsEnabled()) return;

    toggleAiFullTts();
    chat.say(BROADCAST_USERNAME, FULL_TTS_DISABLED_MESSAGE);
  },
  [ADD_MANUALLY_TO_PLAYERS_QUEUE_KEY]: async ({ chat, value }) => {
    if (!value) return;

    const parts = value.split(COMMAND_DELIMITER).map((part) => part.trim());
    if (parts.length > 2) {
      chat.say(BROADCAST_USERNAME, `Usá el formato ${ADD_MANUALLY_TO_PLAYERS_QUEUE_KEY} usuario / prioritario.`);
      return;
    }
    const [rawUsername, extraValue] = parts;
    const username = normalizeTwitchUsername(rawUsername || '');
    if (!username) {
      chat.say(BROADCAST_USERNAME, 'Necesito un usuario válido para agregar a la lista. Podés usarlo con o sin @.');
      return;
    }
    const withPriority = PLAYERS_QUEUE_PRIORITY_KEY.includes(extraValue?.trim()?.toLowerCase());

    gameQueue.joinQueueManually(username, withPriority);
    const list = gameQueue.getOrderedQueue();
    chat.say(BROADCAST_USERNAME, PLAYERS_QUEUE_SUCCESS_MESSAGE.replace(STRING_PARAM, list));
  },
  [MOVE_PLAYER_FROM_QUEUE_KEY]: async ({ chat, value }) => {
    if (!value) return;

    gameQueue.moveToEndFromQueue(value);
    const list = gameQueue.getOrderedQueue();
    chat.say(BROADCAST_USERNAME, PLAYERS_QUEUE_SUCCESS_MESSAGE.replace(STRING_PARAM, list));
  },
  [DELETE_PLAYER_FROM_QUEUE_KEY]: async ({ chat, value }) => {
    if (!value) return;

    gameQueue.removeFromQueue(value);
    const list = gameQueue.getOrderedQueue();
    chat.say(BROADCAST_USERNAME, PLAYERS_QUEUE_SUCCESS_MESSAGE.replace(STRING_PARAM, list));
  },
  [CLEAN_PLAYERS_QUEUE_KEY]: async ({ chat }) => {
    gameQueue.deleteQueue();
    chat.say(BROADCAST_USERNAME, PLAYERS_QUEUE_CLEAN_SUCCESS_MESSAGE);
  },
  [PLAYERS_QUEUE_ON]: async ({ chat }) => {
    gameQueue.resumeJoin();
    chat.say(BROADCAST_USERNAME, PLAYERS_QUEUE_ON_MESSAGE);
  },
  [PLAYERS_QUEUE_OFF]: async ({ chat }) => {
    gameQueue.stopJoin();
    chat.say(BROADCAST_USERNAME, PLAYERS_QUEUE_OFF_MESSAGE);
  },
  [LOTTERY_START_COMMAND]: async ({ chat }) => {
    const winner = lottery.start(() => {
      chat.say(BROADCAST_USERNAME, LOTTERY_PAUSED);
    });

    if (!winner) {
      chat.say(BROADCAST_USERNAME, LOTTERY_NO_USERS);
      return;
    }

    chat.say(BROADCAST_USERNAME, LOTTERY_START_SUCCESS);
    const allUsers = lottery.getList();
    const firstUsers = allUsers.slice(0, LOTTERY_EVENT_USERS_LENGTH);
    if (!firstUsers.includes(winner)) {
      firstUsers.push(winner);
    }
    sendEventLotteryWinner(winner, firstUsers);
    await delay(LOTTERY_DELAY);

    chat.say(BROADCAST_USERNAME, LOTTERY_START_WINNER.replace('__PARAM__', winner));
  },
  [LOTTERY_CLEAN_COMMAND]: ({ chat }) => {
    lottery.clean();
    chat.say(BROADCAST_USERNAME, LOTTERY_CLEAN_SUCCESS);
  },
  [LOTTERY_REMOVE_COMMAND]: ({ chat, value }) => {
    const username = normalizeTwitchUsername(value || '');
    if (!username) {
      chat.say(BROADCAST_USERNAME, 'Necesito un usuario válido para quitar del sorteo. Podés usarlo con o sin @.');
      return;
    }
    const removed = lottery.remove(username);
    if (removed) {
      chat.say(BROADCAST_USERNAME, LOTTERY_REMOVE_SUCCESS.replace('__PARAM__', username));
    } else {
      chat.say(BROADCAST_USERNAME, LOTTERY_REMOVE_FAIL.replace('__PARAM__', username));
    }
  },
  [LOTTERY_PAUSE_COMMAND]: ({ chat }) => {
    lottery.pause();
    chat.say(BROADCAST_USERNAME, LOTTERY_PAUSED);
  },
  [LOTTERY_RESUME_COMMAND]: ({ chat }) => {
    lottery.resume();
    chat.say(BROADCAST_USERNAME, LOTTERY_RESUMED);
  },
};

export default MOD_ACTIONS;
