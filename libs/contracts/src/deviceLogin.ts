import { z } from 'zod';

/**
 * The desktop app's Twitch logins with a code (Twitch's Device Code Flow): POST /auth/twitch/device starts one, GET
 * /auth/twitch/device/:id says where it is (and opens the panel session when the panel's ends), DELETE gives it up.
 */

/** The panel's login (also the broadcaster's), or the login of an account that runs a channel. */
export const deviceLoginRequestSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('panel') }),
  z.object({
    kind: z.literal('account'),
    role: z.enum(['broadcaster', 'bot']),
    username: z.string().max(100),
    channel: z.string().max(100).optional(),
  }),
]);
export type DeviceLoginRequest = z.infer<typeof deviceLoginRequestSchema>;

export const deviceLoginPendingSchema = z.object({
  status: z.literal('pending'),
  /** The code the person sees, and may type on Twitch's activation page. */
  userCode: z.string(),
  /** Twitch's activation page, with the code already filled in. */
  verificationUri: z.string(),
  /** When the code stops working (milliseconds since the epoch). */
  expiresAt: z.number(),
  /** The account that has to authorize it (an account login). */
  account: z.string().optional(),
  /** A second code: the account also runs a bot, whose permissions Twitch has to add. */
  again: z.boolean(),
});

export const deviceLoginStateSchema = z.discriminatedUnion('status', [
  deviceLoginPendingSchema,
  /** `account`: the Twitch login that logged in. */
  z.object({ status: z.literal('done'), account: z.string() }),
  /** `error`: the server's message (the panel translates the known ones). */
  z.object({ status: z.literal('failed'), error: z.string() }),
]);
export type DeviceLoginState = z.infer<typeof deviceLoginStateSchema>;

/** A login that just started: its ID (a secret: only who started it follows it) and its code. */
export const deviceLoginStartSchema = z.object({ id: z.string(), state: deviceLoginPendingSchema });
export type DeviceLoginStart = z.infer<typeof deviceLoginStartSchema>;
