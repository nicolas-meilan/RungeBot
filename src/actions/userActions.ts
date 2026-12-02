import { sendEventClip } from '../services/botEvents';
import { getBotTokens } from '../services/twitch/auth';
import { createClipForCommand } from '../services/twitch/clip';
import {
  ADD_TO_PLAYERS_QUEUE_KEY,
  ADD_TO_PLAYERS_QUEUE_KEY_ALIAS,
  COMMANDS_KEY,
  COMMANDS_RESPONSE_KEY,
  CLIP_ACTION_ERROR,
  CLIP_ACTION_SUCCESS,
  CLIP_ACTION_SUCCESS_EDIT_AVAILABLE,
  CREATE_CLIP_KEY,
  LEAVE_PLAYERS_QUEUE_KEY,
  PLAYERS_QUEUE_NO_FOLLOWER,
  PLAYERS_QUEUE_OFF_MESSAGE,
  PLAYERS_QUEUE_SUCCESS_MESSAGE,
  LOTTERY_LIST,
  LOTTERY_STATUS_JOINED,
  LOTTERY_STATUS_NOT_JOINED,
  STRING_PARAM,
  LOTTERY_COMMAND,
  LOTTERY_STATUS_COMMAND,
  LOTTERY_LIST_COMMAND,
  LOTTERY_ONLY_SUBS,
  LOTTERY_PAUSED,
  HELP_COMMAND,
  SHOW_COMMAND_SYNTAX_KEY,
  MOD_COMMANDS_KEY,
  MOD_COMMANDS_RESPONSE_KEY,
  PLAYERS_KEY,
  PLAYERS_LIST_ALIAS_KEY,
  PLAYERS_LIST_KEY,
  VIP_COMMANDS_KEY,
  VIP_COMMANDS_RESPONSE_KEY,
} from '../configuration/chat';
import { ActionsType } from './type';
import gameQueue from '../services/GameQueue';
import { isFollower } from '../services/twitch/user';
import logger from '../utils/logger';
import lottery from '../services/Lottery';
import { joinLottery } from './powerups';
import { getCommandHelp, getCommandSyntax } from '../configuration/commandDescriptions';
import CHAT_KEY_ACTIONS from './chatKeyActions';
import { getConfiguredChatCommandOwnerTwitchId } from '../db/chatCommands';
import { splitChatMessage } from '../utils/chatMessage';

const BROADCAST_USERNAME = process.env.BROADCAST_USERNAME || '';

const sayChatMessages = (chat: Parameters<ActionsType>[0]['chat'], message: string): void => {
  splitChatMessage(message).forEach((part) => chat.say(BROADCAST_USERNAME, part));
};

const USER_ACTIONS: {
  [command: string]: ActionsType;
} = {
  [HELP_COMMAND]: ({ chat, value }) => {
    chat.say(BROADCAST_USERNAME, getCommandHelp(value?.trim() || ''));
  },
  [SHOW_COMMAND_SYNTAX_KEY]: ({ chat, value }) => {
    sayChatMessages(chat, getCommandSyntax(value || ''));
  },
  [COMMANDS_KEY]: async ({ chat }) => {
    const commands = await CHAT_KEY_ACTIONS[COMMANDS_RESPONSE_KEY](
      undefined,
      getConfiguredChatCommandOwnerTwitchId(),
    );
    sayChatMessages(chat, `Lista de comandos: 💻 ${commands}`);
  },
  [MOD_COMMANDS_KEY]: async ({ chat }) => {
    const commands = await CHAT_KEY_ACTIONS[MOD_COMMANDS_RESPONSE_KEY]();
    sayChatMessages(chat, `Lista de comandos para mods: 💻 ${commands}`);
  },
  [VIP_COMMANDS_KEY]: async ({ chat }) => {
    const commands = await CHAT_KEY_ACTIONS[VIP_COMMANDS_RESPONSE_KEY]();
    sayChatMessages(chat, `Lista de comandos VIP: 💻 ${commands}`);
  },
  [PLAYERS_LIST_KEY]: async ({ chat }) => {
    const players = await CHAT_KEY_ACTIONS[PLAYERS_KEY]();
    sayChatMessages(chat, `🎯 Jugadores listos para la acción: ${players}`);
  },
  [PLAYERS_LIST_ALIAS_KEY]: ({ chat }) => {
    USER_ACTIONS[PLAYERS_LIST_KEY]({ chat });
  },
  [ADD_TO_PLAYERS_QUEUE_KEY]: async ({ chat, username, tags }) => {
    if (!username || !tags) return;

    let userIsFollower = !!tags.mod || !!tags.badges?.vip || !!tags.subscriber;
    if (!userIsFollower) {
      const userId = tags['user-id'];
      if (!userId) return;
      try {
        const token = await getBotTokens({ avoidLogin: true });
        if (!token || !token.access_token) return;

        userIsFollower = await isFollower(token.access_token, userId);
      } catch {
        logger.error(`Error checking if user ${username} is a follower`);
        return;
      }
    }

    if (!userIsFollower) {
      chat.say(BROADCAST_USERNAME, PLAYERS_QUEUE_NO_FOLLOWER.replace(STRING_PARAM, username));
      return;
    }

    const joinedCorrectly = gameQueue.joinQueue({
      username,
      isMod: !!tags.mod,
      isVIP: !!tags.badges?.vip,
      isSub: !!tags.subscriber,
      isFollower: userIsFollower,
    }, () => chat.say(BROADCAST_USERNAME, PLAYERS_QUEUE_OFF_MESSAGE));

    if (!joinedCorrectly) return;

    const list = gameQueue.getOrderedQueue();
    chat.say(BROADCAST_USERNAME, PLAYERS_QUEUE_SUCCESS_MESSAGE.replace(STRING_PARAM, list));
  },
  [ADD_TO_PLAYERS_QUEUE_KEY_ALIAS]: ({ chat, username, tags }) => {
    USER_ACTIONS[ADD_TO_PLAYERS_QUEUE_KEY]({ chat, username, tags });
  },
  [LEAVE_PLAYERS_QUEUE_KEY]: ({ chat, username }) => {
    if (!username) return;

    gameQueue.removeFromQueue(username);
    const list = gameQueue.getOrderedQueue();
    chat.say(BROADCAST_USERNAME, PLAYERS_QUEUE_SUCCESS_MESSAGE.replace(STRING_PARAM, list));
  },
  [CREATE_CLIP_KEY]: async ({ chat }) => {
    try {
      const clip = await createClipForCommand();

      const message = clip.edit_url
        ? CLIP_ACTION_SUCCESS_EDIT_AVAILABLE
          .replace(`${STRING_PARAM}1`, clip.url)
          .replace(`${STRING_PARAM}2`, clip.edit_url || '')
        : CLIP_ACTION_SUCCESS
          .replace(STRING_PARAM, clip.url);

      chat.say(BROADCAST_USERNAME, message);

      sendEventClip(clip.embed_url, clip.duration);
    } catch {
      chat.say(BROADCAST_USERNAME, CLIP_ACTION_ERROR);
    }
  },
  [LOTTERY_COMMAND]: ({ chat, username, tags }) => {
    if (!username || !tags) return;
    if (!tags.subscriber) {
      chat.say(BROADCAST_USERNAME, LOTTERY_ONLY_SUBS);
      return;
    }
    joinLottery(chat, username);
  },
  [LOTTERY_STATUS_COMMAND]: ({ chat, username }) => {
    if (!username) return;

    if (lottery.isJoined(username, () => {
      chat.say(BROADCAST_USERNAME, LOTTERY_PAUSED);
    })) {
      chat.say(BROADCAST_USERNAME, LOTTERY_STATUS_JOINED.replace('__PARAM__', username));
    } else {
      chat.say(BROADCAST_USERNAME, LOTTERY_STATUS_NOT_JOINED.replace('__PARAM__', username));
    }
  },
  [LOTTERY_LIST_COMMAND]: ({ chat }) => {
    const count = lottery.getListLength(() => {
      chat.say(BROADCAST_USERNAME, LOTTERY_PAUSED);
    });
    chat.say(BROADCAST_USERNAME, LOTTERY_LIST.replace('__PARAM__', `${count}`));
  },
};

export default USER_ACTIONS;
