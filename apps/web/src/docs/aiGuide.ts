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
const CHANNEL_FIELD = /^broadcaster_user_/;

const eventLines = (): string => EVENTS.map(({ key, description, fields }) => (
  `- ${key}: ${description.en} ${fields.map(({ path }) => path).filter((path) => !CHANNEL_FIELD.test(path)).join(', ')}`
)).join('\n');

const overlayVariables = (): string => OVERLAY_VARIABLES.map(({ name }) => name).join(', ');

const builtins = (): string => [...INFO_BUILTINS, ...ADMIN_BUILTINS].map(({ command }) => command.slice(1)).join(', ');

/** The whole guide, in Markdown. */
export const aiGuide = (): string => `# RungeBot guide for AI agents

RungeBot is a Twitch chat bot configured from a panel. Help the user with commands, reactions, events, timers, lists, and OBS overlay alerts. This file is complete: do not open other pages.

## Rules

- Use only the syntax below. If something is not here, say RungeBot cannot do it; do not invent variables, functions, or fields.
- Ask only what you cannot assume. Write bot messages in the user's language.
- Deliver one valid \`.json\` file (see Import file) with only what was asked, no comments. The user loads it in the panel: **Export and import**. For one small item you may give the fields to type instead.
- You cannot see or change their channel: never say something is saved or tested.
- Never ask for API keys or tokens. The user stores them in the panel, **Variables**, as \`MY_KEY\`.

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

\`eventsub\` keys, and their \`{DATA.<field>}\` (most also have broadcaster_user_name, _login, _id):
${eventLines()}

\`powerup\`: \`eventKey\` is the exact title of a channel point reward, lowercase; same fields as onpowerup.

## Import file

A JSON object; every section is optional: \`commands\`, \`reactions\`, \`events\`, \`timers\`, \`lists\`, \`overlay\`, \`settings\` (leave it out). By default an import only adds what is missing; the panel can also replace commands with the same alias. "Replace everything" deletes the rest of the channel: warn about it.

- Names (aliases, lists, timers): a-z, 0-9, _. Aliases go without \`!\` and cannot be built-in: ${builtins()}.
- commands: \`allowedRoles\` any of ${COMMAND_ROLES.join(', ')} (BASIC = everyone, the default; [] = only the broadcaster; each role counts alone, so list VIP and MOD for both). \`isSubcommand\`: true if only other actions call it. \`response\` up to 4000 characters, \`cooldownSeconds\` 1-86400. Values for when nothing is typed: \`"defaults":[{"targetField":"$arguments","lookupValues":["VOID_ARGUMENTS"],"values":{"<argument>":"..."}}]\` with every required argument.
- definition.request: method GET, POST, PUT, PATCH, or DELETE; url https, without variables in the host; \`headers\` and \`error\` required; \`body\` an object. \`Authorization\` must hold a secret variable (Twitch: after \`Bearer \`).
- reactions: run when a normal message starts with one of \`phrases\` (no \`!\` or \`/\`), then wait \`cooldownSeconds\` (5-86400). For when nobody asks the bot.
- reactions, events, and timers: \`action\` is a template, up to 4000 characters. To use a request, call a subcommand that has it. Timers run only while live, every 1-1440 minutes.
- lists: items need unique \`key\` and \`value\`, plus any fields. Optional \`expireAfterMinutes\` (up to 527040) and \`onExpire\` (an action).
- overlay triggers: \`sourceType\` eventsub or powerup with \`eventKey\`, or command with \`command\` (an alias). Optional \`cooldownSeconds\`, \`queued\`. Elements have \`durationSeconds\` 1-3600 and optional \`delaySeconds\`:
  - text: \`content\` is a list of lines, each a list of \`{"text"}\` or \`{"variable"}\` with optional bold, italic, underline, strike (true), color, background (#rrggbb). All \`style\` fields are required: preset ${TEXT_PRESETS.join('|')}, font ${Object.keys(TEXT_FONTS).join('|')}, align ${TEXT_ALIGNS.join('|')}, size 8-300. \`tts\` reads it aloud.
  - html: \`html\`, \`css\`, \`js\` (all required; js reads \`window.RUNGE_EVENT\`). iframe: \`url\` https.
  - media (image, audio, video): needs a \`.zip\` holding \`data.json\` and \`overlay-assets/<sha256>\`, with \`asset: "<sha256>"\` in the element and \`{sha256, originalName, mediaType, sizeBytes}\` in \`overlay.assets\`. If you cannot build it, let the user add the file in the panel.
  - Overlay variables (no functions): ${overlayVariables()}. DATA fields are the event's, or the command's arguments.

Example:

\`\`\`json
${JSON.stringify(AI_GUIDE_EXAMPLE)}
\`\`\`
`;
