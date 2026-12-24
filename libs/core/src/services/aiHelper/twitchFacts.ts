import type { ChatCommandDefinition, ChatCommandRequest } from '../chatCommandExecutor';
import { quoteBranch } from './listChanges';
import { isAccountName, MissingFactError, TemplateCheckError, UnknownValueError } from './templateError';
import { withTwitchHeaders } from './twitchRequests';

/*
 * What Twitch knows and people ask for the most. The model writes {TWITCH.game}, and the request and the
 * path of its answer are written here: those are what it gets wrong. They are only reads of Twitch, so
 * the command does not wait for the person, like those with a request the model wrote.
 */

/** Each request, and the path of its facts. The first that has them all is used. */
const SOURCES: Array<{ query: string; facts: Record<string, string> }> = [
  { query: 'channels?broadcaster_id={TWITCH_BROADCASTER_ID}', facts: { game: 'data.0.game_name', title: 'data.0.title' } },
  {
    query: 'streams?user_id={TWITCH_BROADCASTER_ID}',
    facts: { viewers: 'data.0.viewer_count', uptime: 'data.0.started_at', game: 'data.0.game_name', title: 'data.0.title' },
  },
  { query: 'channels/followers?broadcaster_id={TWITCH_BROADCASTER_ID}&user_id={USER.id}', facts: { followed_for: 'data.0.followed_at' } },
  { query: 'channels/followers?broadcaster_id={TWITCH_BROADCASTER_ID}', facts: { followers: 'total' } },
  { query: 'subscriptions?broadcaster_id={TWITCH_BROADCASTER_ID}', facts: { subscribers: 'total' } },
  { query: 'users?id={USER.id}', facts: { account_age: 'data.0.created_at' } },
];

/** Dates: what is shown is the time since then. */
const DURATIONS = new Set(['uptime', 'followed_for', 'account_age']);
/** Nothing when the stream is off, or they do not follow. */
const MAY_BE_VOID = ['viewers', 'uptime', 'followed_for'];
const PATHS: Record<string, string> = Object.assign({}, ...SOURCES.map(({ facts }) => facts));
const NAMES = Object.keys(PATHS);

/** For the prompt, and for who makes up a variable. */
export const TWITCH_FACTS_TEXT = '{TWITCH.game} {TWITCH.title} of the stream; {TWITCH.viewers} {TWITCH.uptime}, void when offline; {TWITCH.followers} {TWITCH.subscribers}, how many; {TWITCH.followed_for}, how long who uses it has been following, void when they do not; {TWITCH.account_age}, of who uses it';

// Models also leave out the braces, or take for the user's what is about the user.
const OF_USER = /\bUSER\.(followed_for|account_age)\b/g;
const FACT = /\{\s*TWITCH\.(\w+)\s*\}|\bTWITCH\.(\w+)/g;

/** They are already the time since a date, and models work it out again. */
const DURATION_AGAIN = new RegExp(`\\{\\s*compareDate\\s*=\\s*\\((?:[^(){}]|\\{TIMESTAMP\\})*\\{?TWITCH\\.(${[...DURATIONS].join('|')})\\b\\}?(?:[^(){}]|\\{TIMESTAMP\\})*\\)\\s*\\}`, 'g');
const DURATION_AS_NUMBER = new RegExp(`TWITCH\\.(${[...DURATIONS].join('|')})\\b\\}?\\s*(?:[<>]|[-+*]\\s*\\d)`);

const normalize = (text: string): string => text.replace(OF_USER, 'TWITCH.$1').replace(DURATION_AGAIN, '{TWITCH.$1}');

const pathOf = (name: string): string => {
  if (isAccountName(name)) throw new MissingFactError(`TWITCH.${name} does not exist, and only the person knows it. Nothing was saved. Ask them for it and wait for their answer.`);
  if (!NAMES.includes(name)) throw new UnknownValueError(`TWITCH.${name} does not exist.`);
  return PATHS[name];
};

/** compareDate writes in these two languages. */
const isSpanish = (text: string): boolean => /[áéíóúñ¿¡]|\b(?:hace|sigue|sigues|siguiendo|lleva|desde|que|de|el|la|por|tiene)\b/i.test(text);

const timeSince = (path: string, language: string): string => `{compareDate=({ENDPOINT_RESPONSE.${path}}, {TIMESTAMP}, ${language})}`;

/** What the bot says when a request fails, for the models that forget it. */
export const requestErrorFor = (text: string): string => (
  isSpanish(text) ? 'No pude averiguarlo, prueba de nuevo en un rato.' : 'I could not find it out, try again in a while.'
);

/** The template and the request of a response with {TWITCH...}; undefined when it has none. `otherwise` is the text for when there is nothing to show. */
export const writeTwitchFacts = (text: string, otherwise?: string): { response: string; request: ChatCommandRequest; mayBeVoid: boolean } | undefined => {
  const response = normalize(text);
  const names = [...new Set([...response.matchAll(FACT)].map(([, braced, bare]) => braced ?? bare))];
  if (!names.length) return undefined;
  names.forEach(pathOf);
  const compared = DURATION_AS_NUMBER.exec(response)?.[1];
  if (compared) throw new TemplateCheckError(`{TWITCH.${compared}} is a text that already says the time, like "2 months and 3 days": it cannot be compared or calculated with. Just show it. Nothing was saved.`);
  const source = SOURCES.find(({ facts }) => names.every((name) => name in facts));
  if (!source) {
    throw new TemplateCheckError(`one command cannot show ${names.map((name) => `TWITCH.${name}`).join(' and ')} together: save a subcommand for one of them and call it with {command=(!alias)}. Nothing was saved.`);
  }
  const language = isSpanish(`${response} ${otherwise ?? ''}`) ? 'es' : 'en';
  const written = response.replace(FACT, (_, braced?: string, bare?: string) => {
    const name = braced ?? bare!;
    return DURATIONS.has(name) ? timeSince(source.facts[name], language) : `{ENDPOINT_RESPONSE.${source.facts[name]}}`;
  });
  const voidable = names.find((name) => MAY_BE_VOID.includes(name));
  const shown = voidable && otherwise
    ? `{if=({ENDPOINT_RESPONSE.${source.facts[voidable]}} == void / ${quoteBranch(otherwise)} / ${quoteBranch(written)})}`
    : written;
  const duration = names.find((name) => DURATIONS.has(name));
  return {
    // An alert cannot work out a time: the command leaves it there for it.
    response: duration && !response.includes('{silent=') ? `${shown}{silent=(${timeSince(source.facts[duration], language)})}` : shown,
    request: withTwitchHeaders({
      method: 'GET',
      url: `https://api.twitch.tv/helix/${source.query}`,
      headers: {},
      error: requestErrorFor(`${response} ${otherwise ?? ''}`),
    }),
    mayBeVoid: !!voidable && !otherwise,
  };
};

/** An alert shows the facts of its command: as Twitch answers them, or the time the command left for it. */
export const readTwitchFacts = (text: string): string => normalize(text).replace(FACT, (_, braced?: string, bare?: string) => {
  const name = braced ?? bare!;
  const path = pathOf(name);
  return DURATIONS.has(name) ? '{SILENT_RESPONSE}' : `{ENDPOINT_RESPONSE.${path}}`;
});

/** Rejects an alert with facts (`text` as the model wrote it) that what shows it does not ask Twitch for. */
export const requireShownFacts = (text: string, command?: ChatCommandDefinition): void => {
  for (const [, braced, bare] of normalize(text).matchAll(FACT)) {
    const name = braced ?? bare;
    const path = `{ENDPOINT_RESPONSE.${pathOf(name)}}`;
    const left = command?.response.split('{silent=')[1] ?? '';
    if (DURATIONS.has(name) ? left.includes(path) : command?.request) continue;
    throw new TemplateCheckError(`{TWITCH.${name}} is empty in this alert: only the alert of a command that shows it has it. Show {RESPONSE}, what the command says, or put it in the response of the command first. Nothing was saved.`);
  }
};
