import {
  VALORANT_RANDOM_AGENT_ACTION,
  VALORANT_RANDOM_AGENT_KEY,
} from '../configuration/chat';
import { ActionsType } from './type';

const BROADCAST_USERNAME = process.env.BROADCAST_USERNAME || '';

const VIP_ACTIONS: {
  [command: string]: ActionsType;
} = {
  [VALORANT_RANDOM_AGENT_KEY]: ({ chat }) =>  {
    chat.say(BROADCAST_USERNAME, VALORANT_RANDOM_AGENT_ACTION);
  },
};

export default VIP_ACTIONS;
