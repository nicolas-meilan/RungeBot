import { COMMAND_ROLES } from '@runge-bot/contracts/channels';
import { DEFAULT_TEXT_STYLE, TEXT_ALIGNS, TEXT_FONTS, TEXT_PRESETS } from '@runge-bot/contracts/overlayText';
import type { TemplateContext } from './model';
import {
  ADMIN_BUILTINS, EVENTS, FUNCTIONS, INFO_BUILTINS, OVERLAY_VARIABLES, REQUEST_VARIABLES, VARIABLES, type ReferenceEntry,
} from './reference';

/*
 * The guide for external AI agents, published as docs/ai.md by scripts/build-docs-site.mjs. It is written
 * from the documentation's reference, so it follows the code by itself, and it is one short file: an
 * agent needs nothing else. tests/integration/docs/aiGuide.test.ts imports its example, checks the
 * limits it names against the core, and caps its size.
 */

/** A file the guide shows whole: every part an agent may write, as small as it can be. */
export const AI_GUIDE_EXAMPLE = {
  commands: [
    {
      aliases: ['dice', 'roll'],
      description: 'Rolls a die',
      allowedRoles: ['BASIC'],
      definition: { response: '{USER.displayName} rolled {random=(1,6)}', cooldownSeconds: 5 },
    },
    {
      aliases: ['join'],
      description: 'Joins the queue',
      definition: { response: '{if=({addlistitem=(queue, {USER.displayName})} == true / You are in! / You are already in, or it is closed)}' },
    },
    {
      aliases: ['followers'],
      description: 'Follower count',
      allowedRoles: ['VIP', 'MOD'],
      definition: {
        response: 'We are {ENDPOINT_RESPONSE.total}!',
        request: {
          method: 'GET',
          url: 'https://api.twitch.tv/helix/channels/followers?broadcaster_id={TWITCH_BROADCASTER_ID}',
          headers: { 'Client-Id': '{TWITCH_APP_CLIENT_ID}', Authorization: 'Bearer {TWITCH_USER_ACCESS_TOKEN}' },
          error: 'Twitch failed ({ENDPOINT_ERROR.status})',
        },
      },
    },
  ],
  reactions: [{ phrases: ['hello', 'hi'], action: 'Hi, {USER.displayName}!' }],
  events: [
    { sourceType: 'eventsub', eventKey: 'onraid', action: 'Thanks for the raid, {DATA.from_broadcaster_user_name}!' },
    { sourceType: 'powerup', eventKey: 'hydrate', action: '{USER.displayName} says: drink water!' },
  ],
  timers: [{ name: 'dice_tip', intervalMinutes: 30, action: 'Try !dice' }],
  lists: [{ name: 'queue', isAvailable: true, items: [{ key: 'ana', value: 'Ana' }] }],
  overlay: {
    width: 1920,
    height: 1080,
    assets: [],
    triggers: [{
      sourceType: 'eventsub',
      eventKey: 'onraid',
      enabled: true,
      elements: [{
        type: 'text',
        durationSeconds: 8,
        config: {
          layout: { x: 460, y: 100, width: 1000, height: 200 },
          content: [[{ text: 'Raid by ' }, { variable: 'USER.displayName', bold: true }]],
          style: { ...DEFAULT_TEXT_STYLE, preset: 'outline' },
          visible: true,
          tts: false,
        },
      }],
    }],
  },
};

/** The names the music takes, and what `!songs` does: the test keeps them equal to the core's. */
const MUSIC_NAMES = ['songs', 'sr', 'currentsong'];
const MUSIC_SUBCOMMANDS = ['request', 'current', 'next', 'list', 'playlist', 'skip', 'delete', 'promote', 'pause', 'play', 'volume', 'save'];

const CONTEXT_NAMES: Record<TemplateContext, string> = {
  command: 'command', request: 'request', response: 'response', error: 'error', reaction: 'reaction', event: 'event', timer: 'timer', expiration: 'list expiration',
};
const COMMAND_CONTEXTS: TemplateContext[] = ['command', 'request', 'response', 'error'];

/** Where entries work, in words: "Anywhere", "In commands, event". */
const whereOf = (contexts: TemplateContext[]): string => {
  if (contexts.length === Object.keys(CONTEXT_NAMES).length) return 'Anywhere';
  const inCommands = COMMAND_CONTEXTS.every((context) => contexts.includes(context));
  const rest = contexts.filter((context) => !inCommands || !COMMAND_CONTEXTS.includes(context)).map((context) => CONTEXT_NAMES[context]);
  return `In ${[...(inCommands ? ['commands'] : []), ...rest].join(', ')}`;
};

const entryLine = ({ insert, example, description }: ReferenceEntry): string => {
  const shown = typeof example === 'string' ? example : example?.en;
  return `- \`${insert}\` ${description.en}${shown && shown !== insert && !description.en.includes(`\`${shown}\``) ? ` Ex: \`${shown}\`` : ''}`;
};

/** Entries under the places they work in, each place once. */
const byPlace = (entries: ReferenceEntry[]): string => {
  const places = new Map<string, string[]>();
  for (const entry of entries) {
    const where = whereOf(entry.contexts);
    places.set(where, [...(places.get(where) ?? []), entryLine(entry)]);
  }
  return [...places].map(([where, lines]) => `${where}:\n${lines.join('\n')}`).join('\n');
};

/** The fields almost every event has: named once. */
const SHARED_FIELD = /^(broadcaster_)?user_(id|login|name)$/;

const eventLines = (): string => EVENTS.map(({ key, description, fields }) => (
  `- ${key}: ${description.en} ${fields.map(({ path }) => path).filter((path) => !SHARED_FIELD.test(path)).join(', ')}`
)).join('\n');

const overlayVariables = (): string => OVERLAY_VARIABLES.map(({ name }) => name).join(', ');

const builtins = (): string => [...INFO_BUILTINS, ...ADMIN_BUILTINS].map(({ command }) => command.slice(1)).join(', ');

/** The whole guide, in Markdown. */
export const aiGuide = (): string => `# RungeBot guide for AI agents

RungeBot is a Twitch chat bot configured from a panel. Help the user with commands, reactions, events, timers, lists, and OBS overlay alerts, and tell them where the panel already does the rest. This file is complete: do not open other pages.

## Rules

- First look at What the panel already does: do not rebuild it with commands and lists.
- Use only the syntax below. If something is not here, say RungeBot cannot do it; do not invent variables, functions, or fields.
- Ask only what you cannot assume. Write bot messages in the user's language.
- Deliver one valid \`.json\` file (see Import file) with only what was asked, no comments. The user loads it in the panel: **Settings > Export and import**. For one small item you may give the fields to type instead.
- You cannot see or change their channel: never say something is saved or tested.
- Never ask for API keys or tokens. The user stores them in the panel, **Settings > Private variables**, as \`MY_KEY\`.

## What the panel already does

Each is a page of the panel (Spanish name in parentheses). You cannot set these up with templates; say where to go.

- **Giveaways** (Sorteos): the user writes the prize, chooses a battle, the command to join, and who can join. People join in the chat, fight a boss ("calamidad" in Spanish) in the overlay, and the last one standing wins, drawn at random. Optional battle cry: the finalist must write in the chat to win, or the boss wins and there can be a rematch without them. For any giveaway or raffle, send them here; there is no file for it.
- **Music** (Música): song requests in the overlay. Off until turned on there. Chat: \`!sr <name, YouTube link, or Spotify link>\`, \`!currentsong\`, \`!songs\` with ${MUSIC_SUBCOMMANDS.join(', ')}. Queue, playlist, limits, and roles are set there, and a switch plays the music in RungeBot instead of the overlay (starting a stream turns it off).
- **Commands** (Comandos) has ready-made Twitch commands (follow age, uptime, title, game, clips, shoutouts, moderation) to add from its editor, and **Alerts** (Alertas) has base alerts with sound for follows, subs, gifts, bits, and raids. Offer them before writing your own.
- **Artificial Intelligence** (Inteligencia Artificial): with an OpenAI-compatible server, the bot answers mentions in the chat and an assistant in the panel makes changes.
- **Settings** (Ajustes): moderators' options, secret variables, export/import. **Alerts > Browser source** has the URL to add in OBS; alerts, music, and giveaways show in that one source.

## Templates

Responses and actions are text with \`{...}\`. Twitch shows up to 500 characters.

- Argument: a lowercase \`{name}\` is what the viewer types after the command. Several are typed in order, separated by \`/\` (or \`argumentSeparator\`; only with 2+ arguments). \`optionalArguments\` lists names that can be left out.
- Functions nest. Parts are separated by \`/\` or \`,\` as shown; quote a text containing a comma. List functions answer true/false: put them in \`if\` or \`silent\`.
- Call a command: \`{command=(!alias value)}\`; with several arguments, \`{command=(!alias a=1 / b=2)}\`. Plain \`!alias\` text runs nothing. The called command must allow everyone the caller allows; events and timers can call any; reactions, those the viewer can use.
- Lists, \`{LIST.}\`: \`{LIST.name.value}\` all values, \`{LIST.name.value.0}\` first, \`{LIST.name.find(key).field}\` one item, \`{LIST.name.ison}\` open. Missing fields show \`void\`.

### Variables

${/* The rule about lists above says more. */ byPlace(VARIABLES.filter(({ name }) => name !== 'LIST'))}

Only in a request's url, headers, and body:
${REQUEST_VARIABLES.map(({ insert, description, secret }) => `- \`${insert}\` ${description.en}${secret ? ' Headers only.' : ''}`).join('\n')}

### Functions

${FUNCTIONS.map(entryLine).join('\n')}

## Events

\`eventsub\` keys, and their \`{DATA.<field>}\` (most also have user_name, _login, _id, and broadcaster_user_name, _login, _id):
${eventLines()}

\`powerup\`: \`eventKey\` is the exact title of a channel point reward, lowercase; same fields as onpowerup.

## Import file

A JSON object; every section is optional: \`commands\`, \`reactions\`, \`events\`, \`timers\`, \`lists\`, \`overlay\`, \`music\`, \`settings\` (leave it out). By default an import only adds what is missing; the panel can also replace commands with the same alias. "Replace everything" deletes the rest of the channel: warn about it.

- Names (aliases, lists, timers): a-z, 0-9, _. Aliases go without \`!\` and cannot be built-in: ${builtins()}; nor, while Music is on, ${MUSIC_NAMES.join(', ')}; nor the command to join a giveaway that goes on. Every item but lists takes an optional \`description\`.
- commands: \`allowedRoles\` any of ${COMMAND_ROLES.join(', ')} (BASIC = everyone, the default; [] = only the broadcaster; each role counts alone, so list VIP and MOD for both). \`isSubcommand\`: true if only other actions call it. \`response\` up to 4000 characters, \`cooldownSeconds\` 1-86400. Values for when nothing is typed: \`"defaults":[{"targetField":"$arguments","lookupValues":["VOID_ARGUMENTS"],"values":{"<argument>":"..."}}]\` with every required argument.
- definition.request: method GET, POST, PUT, PATCH, or DELETE; url https, without variables in the host; \`headers\` and \`error\` required; \`body\` an object. \`Authorization\` must hold a secret variable (Twitch: after \`Bearer \`).
- reactions: run when a normal message starts with one of \`phrases\` (no \`!\` or \`/\`), then wait \`cooldownSeconds\` (5-86400). For when nobody asks the bot.
- reactions, events, and timers: \`action\` is a template, up to 4000 characters. To use a request, call a subcommand that has it. Timers run only while live, every 1-1440 minutes.
- lists: items need unique \`key\` and \`value\`, plus any fields. Optional \`expireAfterMinutes\` (up to 527040) and \`onExpire\` (an action, only with it).
- music: only a playlist, for songs whose YouTube IDs the user gave: \`{"settings":{"enabled":true},"playlist":[{"provider":"youtube","trackId":"<video ID>","title":"...","artist":"..."}]}\`. The settings count only in a channel that never used Music.
- overlay triggers: \`sourceType\` eventsub or powerup with \`eventKey\`, command with \`command\` (an alias), or builtin with a built-in \`command\`. Optional \`cooldownSeconds\`, \`queued\`. Elements have \`durationSeconds\` 1-3600 and optional \`delaySeconds\`:
  - text: \`content\` is a list of lines, each a list of \`{"text"}\` or \`{"variable"}\` with optional bold, italic, underline, strike (true), color, background (#rrggbb). All \`style\` fields are required: preset ${TEXT_PRESETS.join('|')}, font ${Object.keys(TEXT_FONTS).join('|')}, align ${TEXT_ALIGNS.join('|')}, size 8-300. \`tts\` reads it aloud.
  - html: \`html\`, \`css\`, \`js\` (all required; js reads \`window.RUNGE_EVENT\`). iframe: \`url\` https.
  - media (image, audio, video): needs a \`.zip\` holding \`data.json\` and \`overlay-assets/<sha256>\`, with \`asset: "<sha256>"\` in the element and \`{sha256, originalName, mediaType, sizeBytes}\` in \`overlay.assets\`. If you cannot build it, let the user add the file in the panel.
  - Pages made for an iframe element, with a transparent background and the message in \`text\` (up to 140 characters; write %26 for & and %23 for #): \`https://rungebot.app/alert/?text=...&sound=chime|party|musicbox|arcade|fanfare&vol=0.2&dur=8\` shows it with a tune, 3:1; \`https://rungebot.app/clipviewer/?channel=<login>&text=...&vol=0.2&dur=70\` plays a random clip of a channel (\`&lastclip\` the newest; \`clip=<id>\` instead of \`channel\`, that one). \`dur\` equals the element's \`durationSeconds\`.
  - Overlay variables (no functions): ${overlayVariables()}. DATA fields are the event's, or the command's arguments.

Example:

\`\`\`json
${JSON.stringify(AI_GUIDE_EXAMPLE)}
\`\`\`
`;
