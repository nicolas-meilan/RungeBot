import { z } from 'zod';
import { BATTLE_CONTRACT, isBattleUrl } from './battle';

/*
 * Giveaways: the catalog of battles, which the server reads from the website, and the panel API
 * (/api/channels/:channelId/giveaways/...). The core checks the rules; these schemas check shapes.
 */

export const BATTLE_CATALOG_URL = 'https://rungebot.app/giveaways/catalog.json';
export const BATTLE_CATALOG_VERSION = 1;
const MAX_BATTLES = 100;

const bothLanguages = z.object({ es: z.string().trim().min(1).max(60), en: z.string().trim().min(1).max(60) });
const battleUrl = z.string().max(300).refine(isBattleUrl);

export const battleSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  name: bothLanguages,
  /** What its people are: soldiers, pirates. */
  fighters: bothLanguages,
  url: battleUrl,
  thumbnail: battleUrl,
});
export type Battle = z.infer<typeof battleSchema>;

/**
 * The battles of a catalog that this version can run. An entry that is wrong, repeated, or of another contract is left
 * out and the rest stay. Throws when the file is not a catalog.
 */
export const readBattleCatalog = (value: unknown): Battle[] => {
  const { battles } = z.object({ version: z.literal(BATTLE_CATALOG_VERSION), battles: z.array(z.unknown()).max(MAX_BATTLES) }).parse(value);
  const found = new Map<string, Battle>();
  for (const entry of battles) {
    const { success, data } = battleSchema.extend({ contract: z.literal(BATTLE_CONTRACT) }).safeParse(entry);
    if (!success || found.has(data.id)) continue;
    const { id, name, fighters, url, thumbnail } = data;
    found.set(id, { id, name, fighters, url, thumbnail });
  }
  return [...found.values()];
};

/** GET /giveaways/battles. `failed`: the catalog could not be read, and there is none from before. */
export const battleListSchema = z.object({ battles: z.array(battleSchema), failed: z.boolean() });
export type BattleList = z.infer<typeof battleListSchema>;

export const giveawayLanguageSchema = z.enum(['es', 'en']);
export type GiveawayLanguage = z.infer<typeof giveawayLanguageSchema>;

export const giveawayPhaseSchema = z.enum(['open', 'closed', 'fight', 'cry', 'won', 'lost']);
export type GiveawayPhase = z.infer<typeof giveawayPhaseSchema>;

const personSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  color: z.string().nullable(),
  avatar: z.string().nullable(),
});
export type GiveawayPerson = z.infer<typeof personSchema>;

const battlePlayerSchema = z.object({ name: z.string(), color: z.string().optional(), avatar: z.string().optional() });

const battleStreamerSchema = z.object({ name: z.string(), avatar: z.string().optional() });

/** What the panel's own battle page shows: the shape of BattleStage (battle.ts). */
export const battleStageSchema = z.object({
  round: z.string(),
  url: battleUrl,
  lang: giveawayLanguageSchema,
  phase: z.enum(['lobby', 'fight', 'won', 'lost']),
  title: z.string(),
  command: z.string(),
  streamer: battleStreamerSchema.optional(),
  count: z.number().int(),
  players: z.array(battlePlayerSchema),
  seconds: z.number(),
  cry: z.number(),
  elapsed: z.number(),
  fallen: battlePlayerSchema.optional(),
  text: z.string().optional(),
});

const allowedRolesSchema = z.array(z.enum(['BASIC', 'SUBSCRIPTOR', 'VIP', 'MOD', 'BOT'])).max(5);

export const giveawaySchema = z.object({
  id: z.number().int(),
  prize: z.string(),
  /** Without !. */
  command: z.string(),
  allowedRoles: z.array(z.string()),
  language: giveawayLanguageSchema,
  /** Null: it goes only in the chat. */
  battleId: z.string().nullable(),
  crySeconds: z.number().int(),
  /** How long the fight lasts until one is left. */
  durationSeconds: z.number().int(),
  phase: giveawayPhaseSchema,
  /** Who is in: in a rematch, without the ones who did not write. */
  count: z.number().int(),
  /** The last ones who joined, the newest first. */
  people: z.array(personSchema),
  /** The last one standing; null until the fight is over. */
  finalist: personSchema.nullable(),
  /** What the finalist wrote. */
  cry: z.string().nullable(),
  /** What is left to write, while the finalist has to. */
  secondsLeft: z.number().nullable(),
  stage: battleStageSchema.nullable(),
});
export type Giveaway = z.infer<typeof giveawaySchema>;

export const pastGiveawaySchema = z.object({
  id: z.number().int(),
  prize: z.string(),
  /** Null: the boss won, or it was cancelled. */
  winner: z.string().nullable(),
  /** Cancelled after the draw. */
  cancelled: z.boolean(),
  people: z.number().int(),
  endedAt: z.number(),
});
export type PastGiveaway = z.infer<typeof pastGiveawaySchema>;

/** GET /giveaways */
export const giveawayStateSchema = z.object({
  current: giveawaySchema.nullable(),
  past: z.array(pastGiveawaySchema),
  /** The settings of the last one, for the next. */
  last: giveawaySchema.pick({ command: true, allowedRoles: true, language: true, battleId: true, crySeconds: true, durationSeconds: true }).nullable(),
  overlayConnected: z.boolean(),
  /** The owner of the channel, for the previews of the battles. */
  streamer: battleStreamerSchema.optional(),
});
export type GiveawayState = z.infer<typeof giveawayStateSchema>;

/** POST /giveaways */
export const giveawayInputSchema = z.object({
  prize: z.string().max(200),
  command: z.string().max(60),
  allowedRoles: allowedRolesSchema,
  language: giveawayLanguageSchema,
  battleId: z.string().max(40).nullable(),
  crySeconds: z.number().int(),
  durationSeconds: z.number().int(),
}).strict();
export type GiveawayInput = z.infer<typeof giveawayInputSchema>;

/** POST /giveaways/current */
export const giveawayActionSchema = z.discriminatedUnion('action', [
  /** `win` and `lose` decide for a finalist who has to write; `finish` leaves a giveaway that ended, and `cancel` one that did not. */
  z.object({ action: z.enum(['close', 'reopen', 'fight', 'win', 'lose', 'rematch', 'finish', 'cancel']) }).strict(),
  /** Another prize for the same people, after a victory. */
  z.object({ action: z.literal('again'), prize: z.string().max(200) }).strict(),
]);
export type GiveawayAction = z.infer<typeof giveawayActionSchema>;

/** POST /giveaways/test */
export const giveawayTestSchema = z.object({ battleId: z.string().max(40), language: giveawayLanguageSchema }).strict();
export type GiveawayTest = z.infer<typeof giveawayTestSchema>;

/** The same as the one of the core: with fewer the panel does not offer the fight. */
export const MIN_GIVEAWAY_PEOPLE = 2;
