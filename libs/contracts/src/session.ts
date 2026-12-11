import { z } from 'zod';

/** What a panel user is in a channel: its broadcaster, or a moderator the channel lets in (allowModPanel). */
export const channelAccessSchema = z.enum(['broadcaster', 'moderator']);
export type ChannelAccess = z.infer<typeof channelAccessSchema>;

export const panelChannelSchema = z.object({
  /** Stable, non-sequential public channel ID used by panel routes and API calls. */
  id: z.string().uuid(),
  /** The broadcaster's Twitch login. */
  name: z.string(),
  access: channelAccessSchema,
  /** The Twitch login of the channel's bot, or null before one is chosen. */
  bot: z.string().nullable(),
  /** Whether the broadcaster's account has its tokens: false until it logs in to connect the channel (or after they are lost). */
  broadcasterConnected: z.boolean(),
  /** Whether the bot can run the channel: it has a bot, and both accounts have their tokens. */
  ready: z.boolean(),
});
export type PanelChannel = z.infer<typeof panelChannelSchema>;

/** The account of the person logged in to the panel. */
export const sessionUserSchema = z.object({
  /** Stable, non-sequential public account ID. */
  id: z.string().uuid(),
  twitchId: z.string(),
  /** The Twitch login. */
  login: z.string(),
  /** The name in the bot. New accounts get a generic one: the panel asks to change it while usernameChosen is false. */
  username: z.string(),
  usernameChosen: z.boolean(),
  /** The version (date) of the terms the account accepted, or null: the panel asks again when LEGAL_VERSION differs. */
  termsAcceptedVersion: z.string().nullable(),
  /** Whether the account shares its channel's anonymous statistics and its panel's usage. */
  shareStats: z.boolean(),
});
export type SessionUser = z.infer<typeof sessionUserSchema>;

/** GET /api/session: who is logged in to the panel and the channels they can manage. */
export const sessionSchema = z.object({
  user: sessionUserSchema,
  channels: z.array(panelChannelSchema),
});
export type Session = z.infer<typeof sessionSchema>;

/** PUT /api/session/username: 3 to 25 letters, numbers, or underscores (the core checks it), not taken. */
export const setUsernameSchema = z.object({ username: z.string().max(100) });
export type SetUsername = z.infer<typeof setUsernameSchema>;

/** The answer of PUT /api/session/username. */
export const accountProfileSchema = sessionUserSchema.pick({ username: true, usernameChosen: true });
export type AccountProfile = z.infer<typeof accountProfileSchema>;

/** PUT /api/session/terms: accepts the terms of `version` (YYYY-MM-DD) with the statistics switch shown beside them. */
export const acceptTermsSchema = z.object({ version: z.string().max(20), shareStats: z.boolean() });
export type AcceptTerms = z.infer<typeof acceptTermsSchema>;

/** PUT /api/session/share-stats: the account's statistics switch. */
export const setShareStatsSchema = z.object({ shareStats: z.boolean() });
export type SetShareStats = z.infer<typeof setShareStatsSchema>;

/** The answer of both: what the account decided. */
export const accountConsentSchema = sessionUserSchema.pick({ termsAcceptedVersion: true, shareStats: true });
export type AccountConsent = z.infer<typeof accountConsentSchema>;

/**
 * GET /api/session/telemetry: whether the panel sends its anonymous usage, and where. Only when the installation sends
 * (TELEMETRY on, a key, an accepted account) and this account accepted the terms and shares its statistics.
 */
export const panelTelemetrySchema = z.discriminatedUnion('enabled', [
  z.object({ enabled: z.literal(false) }),
  z.object({
    enabled: z.literal(true),
    /** The project's write-only key (public). */
    key: z.string().min(1),
    host: z.string().url(),
    /** The installation's random ID: the distinct ID of every event. */
    installationId: z.string().min(1),
    /** The account's random telemetry ID (sent as `channel_id`). */
    accountId: z.string().min(1),
  }),
]);
export type PanelTelemetry = z.infer<typeof panelTelemetrySchema>;

/** GET /health: the server answers, and the version it runs (public: the About page shows it in a browser). */
export const healthSchema = z.object({ status: z.literal('ok'), version: z.string() });
export type Health = z.infer<typeof healthSchema>;
