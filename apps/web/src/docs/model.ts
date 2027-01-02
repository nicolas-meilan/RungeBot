/*
 * The documentation of the panel (/docs) as data: pages, recipes, and the reference of variables and
 * functions the editors show. Plain TypeScript (no React, no i18n), so the integration tests can run
 * every example against the real template engine and check the answers the documentation shows.
 */

export type DocsLanguage = 'en' | 'es';

/** One value per language of the panel. */
export type Localized<T = string> = Record<DocsLanguage, T>;

/**
 * Where a template runs, which decides what it can use:
 * - command: a command's response.
 * - request: the URL, headers, and body of a command's request.
 * - response: a command's response after its request worked ({ENDPOINT_RESPONSE...}).
 * - error: the error message of a command's request ({ENDPOINT_ERROR...}).
 * - reaction: the action of a reaction, run by whoever wrote the phrase.
 * - event, timer: the action of an event or a timer.
 * - expiration: the action a list runs for each item that expires.
 */
export type TemplateContext = 'command' | 'request' | 'response' | 'error' | 'reaction' | 'event' | 'timer' | 'expiration';

/** The people of the examples. The channel is "streamer"; its bot is "botty". */
export const DOC_USERS = {
  viewer: { username: 'ana', displayName: 'Ana' },
  viewer2: { username: 'beto', displayName: 'Beto' },
  subscriber: { username: 'carla', displayName: 'Carla' },
  vip: { username: 'dani', displayName: 'Dani' },
  mod: { username: 'lucas', displayName: 'Lucas' },
  broadcaster: { username: 'streamer', displayName: 'Streamer' },
} as const;

export type DocUser = keyof typeof DOC_USERS;

export type CommandRole = 'BASIC' | 'SUBSCRIPTOR' | 'VIP' | 'MOD' | 'BOT' | 'BROADCASTER';

/** A command as its editor in the panel saves it. */
export interface CommandStep {
  kind: 'command';
  /** Without the !: ['hola', 'buenas']. */
  aliases: string[];
  response: string;
  /** Who can run it, each role on its own; default everyone. The broadcaster always can. */
  roles?: CommandRole[];
  subcommand?: boolean;
  /** Splits the arguments by this text instead of /. */
  separator?: string;
  optional?: string[];
  description?: string;
  request?: {
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    url: string;
    headers?: Record<string, string>;
    body?: Record<string, unknown>;
    error?: string;
  };
  discord?: DiscordStep;
}

/** What a command or an event posts in Discord: its presence is the checkbox; `message` what Discord gets instead of the chat's text. */
export interface DiscordStep {
  message?: string;
}

/** The action of a Twitch event (key such as onfollow) or of a channel point reward (key = its title). */
export interface EventStep {
  kind: 'event';
  key: string;
  reward?: boolean;
  action: string;
  discord?: DiscordStep;
  /** Seconds until it can run again. */
  cooldown?: number;
}

/** What the bot does when a message starts with one of the phrases. */
export interface ReactionStep {
  kind: 'reaction';
  phrases: string[];
  action: string;
  /** Seconds until it can run again; default 30. */
  cooldown?: number;
}

export interface TimerStep {
  kind: 'timer';
  name: string;
  minutes: number;
  action: string;
}

export interface ListStep {
  kind: 'list';
  name: string;
  /** Items expire this many minutes after they were added, running the action for each one. */
  expiration?: { minutes: number; action?: string };
  items?: Array<Record<string, unknown>>;
}

/** A secret of the channel (Settings → Private variables), such as an API key. */
export interface VariableStep {
  kind: 'variable';
  name: string;
  value: string;
}

/** Default values of a command (its page, Default values): what to use for a field and an input. */
export interface DefaultsStep {
  kind: 'defaults';
  command: string;
  /** $arguments, $result, or a request body field. */
  field: string;
  /** The input it applies to; VOID_ARGUMENTS: when the command gets no arguments. */
  key: string;
  values: Record<string, string | string[]>;
}

/** One element of an overlay trigger, as its editor in the panel sets it. */
export interface OverlayElementStep {
  type: 'media' | 'text' | 'iframe';
  /** Seconds before it shows (0 when missing) and how long it stays. */
  delay?: number;
  duration: number;
  /** media: the library file it shows, by name. */
  file?: string;
  /** media with sound: its volume, 0 to 100. */
  volume?: number;
  /** text: what it says, variables in braces. */
  text?: string;
  /** text: its style and size (canvas pixels). */
  style?: 'classic' | 'tiktok' | 'outline' | 'box';
  size?: number;
  /** text: false hides it, so it is only read aloud. */
  visible?: boolean;
  /** text: read aloud (text-to-speech), at this volume. */
  tts?: boolean;
  ttsVolume?: number;
  /** iframe: the page's URL. */
  url?: string;
}

/** The elements of an overlay trigger (Alerts page): a Twitch event, a reward (by its title), or a command (an alias, without the !). */
export interface OverlayStep {
  kind: 'overlay';
  trigger: { event: string } | { reward: string } | { command: string };
  cooldown?: number;
  elements: OverlayElementStep[];
}

/** A provider setup for the channel's chat AI. The API key itself is never part of a recipe. */
export interface AiStep {
  kind: 'ai';
  provider: string;
  url: string;
  model: string;
  trigger: string;
  language: 'en' | 'es';
}

export type SetupStep = CommandStep | ReactionStep | EventStep | TimerStep | ListStep | VariableStep | DefaultsStep | OverlayStep | AiStep;

/** An answer of the bot. `pattern` (a regular expression) checks answers that change, such as random ones. */
export type Reply = string | { shown: string; pattern: string };

/**
 * Something that happens in the channel, and what the bot answers. `overlay` says what the overlay shows for it:
 * the tests check that the run fires an enabled overlay trigger. `discord` is what gets posted there.
 */
export type Turn =
  | { kind: 'chat'; user: DocUser; message: string; replies: Reply[]; overlay?: string; discord?: Reply[] }
  /** A Twitch event: its EventSub type and payload. */
  | { kind: 'event'; type: string; data: Record<string, unknown>; replies: Reply[]; overlay?: string; discord?: Reply[] }
  /** The timer runs (the stream is live). */
  | { kind: 'timer'; name: string; replies: Reply[] }
  /** The items of the list expire. */
  | { kind: 'expire'; list: string; replies: Reply[] }
  /** Time passes: messages sent with delay arrive. */
  | { kind: 'wait'; seconds: number; replies: Reply[]; discord?: Reply[] };

/** What an API answers in an example (the tests mock it; the page shows it). */
export interface ApiAnswer {
  method: string;
  /** Without the query. */
  url: string;
  status: number;
  json?: unknown;
}

export interface RecipeContent {
  title: string;
  summary: string;
  /** What to create, in order. */
  steps: SetupStep[];
  /** A sample of how it works in the chat. */
  conversation: Turn[];
  /** Short explanations of how it works. */
  notes: string[];
  /** Mock provider responses for this language of the recipe. */
  api?: ApiAnswer[];
}

/** The groups of the recipes page, in order. */
export const RECIPE_GROUPS = ['basics', 'lists', 'events', 'overlay', 'apis'] as const;
export type RecipeGroup = typeof RECIPE_GROUPS[number];

export interface Recipe {
  id: string;
  /** Its group on the recipes page. */
  group: RecipeGroup;
  /** The documentation pages it relates to. */
  topics: DocsPageId[];
  /** The panel's Twitch presets that create these commands, by ID: the page says they come ready. */
  presets?: string[];
  /** The stream is live while it runs (timers and clips need it). */
  online?: boolean;
  api?: ApiAnswer[];
  content: Localized<RecipeContent>;
}

/**
 * A small, checked example: what to create (shown as the panel's fields) and a conversation in the
 * chat. The tests run it like a recipe.
 */
export interface ExampleBlock {
  type: 'example';
  steps?: SetupStep[];
  conversation: Turn[];
  online?: boolean;
  api?: ApiAnswer[];
}

/**
 * The text of a page. Inline text supports `code`, **bold**, and [links](/docs/page#anchor).
 * `heading` ids become anchors (/docs/<page>#<id>); a level 3 heading is a part of the level 2 above it.
 */
export type Block =
  | { type: 'heading'; id: string; text: string; level?: 2 | 3 }
  | { type: 'paragraph'; text: string }
  /** width and height: the file's own, in pixels, so the page does not move when it loads. */
  | { type: 'image'; src: string; alt: string; caption: string; width: number; height: number }
  | { type: 'list'; items: string[]; ordered?: boolean }
  | { type: 'code'; code: string; caption?: string }
  | { type: 'table'; head: string[]; rows: string[][] }
  | { type: 'note'; tone: 'tip' | 'warning'; text: string }
  | ExampleBlock
  /** The steps of a recipe, as the panel's fields, without its conversation. */
  | { type: 'steps'; steps: SetupStep[] }
  /** Tables built from the reference. */
  | { type: 'reference'; of: 'variables' | 'requestVariables' | 'functions' | 'events' | 'infoBuiltins' | 'adminBuiltins' | 'overlayVariables' }
  /** Links to the recipes of this page (on the recipes page, those of one group). */
  | { type: 'recipes'; group?: RecipeGroup };

/** The pages of the guide, in the order of its index. */
export const GUIDE_PAGE_IDS = [
  'start', 'channel', 'commands', 'variables', 'functions', 'subcommands', 'requests', 'defaults', 'lists', 'reactions', 'events', 'timers', 'overlay', 'discord', 'music', 'giveaways', 'ai', 'builtins', 'tools', 'recipes', 'help',
] as const;

/** The comparisons with other bots: only the public site's index lists them, for whoever is still choosing one. */
export const COMPARISON_PAGE_IDS = [
  'best-twitch-bots', 'nightbot-alternative', 'nightbot-commands', 'streamelements-streamlabs-alternative', 'streamerbot-alternative',
] as const;

/** The day every fact of the comparisons was read at its source (YYYY-MM-DD). The pages show it. */
export const COMPARISONS_CHECKED = '2026-12-28';

export const DOCS_PAGE_IDS = [...GUIDE_PAGE_IDS, ...COMPARISON_PAGE_IDS] as const;

export type GuidePageId = typeof GUIDE_PAGE_IDS[number];
export type ComparisonPageId = typeof COMPARISON_PAGE_IDS[number];

export type DocsPageId = typeof DOCS_PAGE_IDS[number];

export interface DocsPage {
  /** Its heading, in the words people look for it with. */
  title: string;
  /** Its name in the index and in the links to it, when the title is too long for them. */
  menu?: string;
  /** One line under the title, also in the index. */
  summary: string;
  /** The day its facts about others were checked (YYYY-MM-DD), shown under the title. */
  checked?: string;
  blocks: Block[];
}

/** The short name of a page: how the index and the links name it. */
export const pageNameOf = ({ menu, title }: Pick<DocsPage, 'menu' | 'title'>): string => menu ?? title;

export const isDocsPageId = (value: string): value is DocsPageId => (DOCS_PAGE_IDS as readonly string[]).includes(value);
