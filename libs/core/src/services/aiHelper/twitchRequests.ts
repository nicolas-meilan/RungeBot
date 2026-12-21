import type { ChatCommandRequest } from '../chatCommandExecutor';
import { TemplateCheckError } from './templateError';

/*
 * What is known of the Twitch API, so the helper's model does not have to remember it: the headers are
 * written here, and an answer is only read by the fields it has. Other addresses, and the paths that are
 * not here, are not looked at.
 */

const HOST = 'https://api.twitch.tv/';
const BASE = `${HOST}helix/`;

interface TwitchRead {
  /** Parameters Twitch asks for. */
  needs: string[];
  /** Fields of each item of data. */
  item: string[];
  /** Fields next to data. */
  root?: string[];
}

/** The GETs the topic requests names. */
const READS: Record<string, TwitchRead> = {
  channels: {
    needs: ['broadcaster_id'],
    item: [
      'game_name', 'title', 'game_id', 'tags', 'delay', 'broadcaster_id', 'broadcaster_login', 'broadcaster_name', 'broadcaster_language',
      'content_classification_labels', 'is_branded_content',
    ],
  },
  'channels/followers': { needs: ['broadcaster_id'], item: ['followed_at', 'user_id', 'user_login', 'user_name'], root: ['total'] },
  streams: {
    needs: [],
    item: ['viewer_count', 'started_at', 'game_name', 'title', 'game_id', 'tags', 'id', 'user_id', 'user_login', 'user_name', 'type', 'language', 'thumbnail_url', 'is_mature'],
  },
  users: {
    needs: [],
    item: ['id', 'login', 'display_name', 'created_at', 'description', 'type', 'broadcaster_type', 'profile_image_url', 'offline_image_url'],
  },
  subscriptions: {
    needs: ['broadcaster_id'],
    item: ['tier', 'is_gift', 'gifter_id', 'gifter_login', 'gifter_name', 'plan_name', 'user_id', 'user_login', 'user_name', 'broadcaster_id', 'broadcaster_login', 'broadcaster_name'],
    root: ['total', 'points'],
  },
  games: { needs: [], item: ['id', 'name', 'box_art_url', 'igdb_id'] },
};

/** Puts the headers of a request to Twitch, which are always the same. */
export const withTwitchHeaders = (request: ChatCommandRequest): ChatCommandRequest => {
  if (!request.url.toLowerCase().startsWith(HOST)) return request;
  // The bot moderates and makes the clips; the rest is the streamer's.
  const byBot = /TWITCH_BOT_(?:ACCESS_TOKEN|USER_ID)/.test(JSON.stringify(request)) || (request.method === 'POST' && /\/helix\/clips\b/i.test(request.url));
  const others = Object.entries(request.headers).filter(([name]) => !['client-id', 'authorization'].includes(name.toLowerCase()));
  return {
    ...request,
    headers: {
      ...Object.fromEntries(others),
      'Client-Id': '{TWITCH_APP_CLIENT_ID}',
      Authorization: `Bearer ${byBot ? '{TWITCH_BOT_ACCESS_TOKEN}' : '{TWITCH_USER_ACCESS_TOKEN}'}`,
    },
  };
};

const findTwitchPath = ({ method, url }: ChatCommandRequest): { path: string; read?: TwitchRead } | undefined => {
  if (!url.toLowerCase().startsWith(HOST)) return undefined;
  const path = url.slice(BASE.length).replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase();
  return { path, read: method === 'GET' ? Object.entries(READS).find(([known]) => known === path)?.[1] : undefined };
};

/** Rejects an address Twitch does not have, and a name where it takes an ID. */
export const checkTwitchRequest = (request: ChatCommandRequest): void => {
  const { url } = request;
  const target = findTwitchPath(request);
  if (!target) return;
  if (!url.toLowerCase().startsWith(BASE)) throw new TemplateCheckError(`The Twitch API is in ${BASE}, not in ${url}.`);
  if (target.path === 'users/follows') throw new TemplateCheckError('Twitch removed users/follows: use channels/followers?broadcaster_id={TWITCH_BROADCASTER_ID}&user_id={USER.id}.');
  const parameters = [...url.matchAll(/[?&]([^=&]+)=([^&]*)/g)];
  const missing = target.read?.needs.filter((name) => !parameters.some(([, given]) => given === name)) ?? [];
  if (missing.length) throw new TemplateCheckError(`${target.path} needs the parameter ${missing.join(', ')}.`);
  for (const [, name, value] of parameters) {
    if (!value) throw new TemplateCheckError(`${name} is empty in the url. The game the streamer is playing is {TWITCH.game}, without a request.`);
    if (/(?:^|_)id$/.test(name) && /\{(?:USER\.(?:username|displayName)|BROADCASTER|TWITCH_\w+_USERNAME)\}/.test(value)) {
      throw new TemplateCheckError(`${name} takes an ID, not a name: {TWITCH_BROADCASTER_ID} is the streamer and {USER.id} is who uses the command.`);
    }
  }
};

/** Rejects a field (`data.0.followed_at`) that the answer of this request does not have, when it is known. */
export const requireResponseField = (request: ChatCommandRequest, field: string): void => {
  const target = findTwitchPath(request);
  if (!target?.read || !field) return;
  const { item, root = [] } = target.read;
  const [first, index, name] = field.split('.');
  const exists = first === 'data'
    ? index === undefined || (/^\d+$/.test(index) && (name === undefined || item.includes(name)))
    : root.includes(first);
  if (exists) return;
  const fields = [...root, ...item.map((known) => `data.0.${known}`)].map((known) => `ENDPOINT_RESPONSE.${known}`);
  throw new TemplateCheckError(`{ENDPOINT_RESPONSE.${field}} does not exist in ${target.path}. It has: ${fields.join(', ')}.`);
};
