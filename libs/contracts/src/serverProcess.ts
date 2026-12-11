import { z } from 'zod';

/**
 * Messages between the embedded server (apps/server embedded.ts, a child process) and the process that
 * started it (the desktop app's main process, or a Node fork in tests). Neither side imports the other.
 */

/** Why the server could not start. */
export const SERVER_START_FAILURES = ['config', 'port-in-use', 'database', 'unknown'] as const;
export const serverStartFailureSchema = z.enum(SERVER_START_FAILURES);
export type ServerStartFailure = z.infer<typeof serverStartFailureSchema>;

/**
 * Something the user should act on, for the parent to show (the desktop app shows a notification). The server only
 * logs it otherwise. Names are Twitch logins, for display only.
 */
export const serverNoticeSchema = z.discriminatedUnion('kind', [
  /** An account's refresh token was rejected: it has to log in again. */
  z.object({ kind: z.literal('login-expired'), account: z.string() }),
  /** A ready channel could not start (its chat, EventSub, or timers). */
  z.object({ kind: z.literal('channel-failed'), channel: z.string() }),
]);
export type ServerNotice = z.infer<typeof serverNoticeSchema>;

/**
 * Whether the server sends anonymous statistics (some account accepted the terms), and the installation's random ID
 * when telemetry is configured. The desktop app keeps it to send its own errors under the same installation.
 */
export const telemetryStatusSchema = z.object({ installationId: z.string().optional(), active: z.boolean() });
export type TelemetryStatus = z.infer<typeof telemetryStatusSchema>;

/** A channel's overlay page, to add as a browser source in OBS. */
export const overlayUrlSchema = z.object({ channel: z.string(), url: z.string() });
export type OverlayUrl = z.infer<typeof overlayUrlSchema>;

/** Labels of the backups the parent may ask for: `daily` ones are pruned to the latest few. */
export const backupLabelSchema = z.enum(['manual', 'daily']);
export type BackupLabel = z.infer<typeof backupLabelSchema>;

/**
 * From the server: it is listening (`url` is undefined in `bot` mode), it could not start, it stopped after a
 * shutdown, a notice, or the answer to a request (same `id`).
 */
export const serverProcessMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready'), url: z.string().optional(), channels: z.array(z.string()), telemetry: telemetryStatusSchema.optional() }),
  z.object({ type: z.literal('failed'), reason: serverStartFailureSchema, message: z.string() }),
  z.object({ type: z.literal('stopped') }),
  z.object({ type: z.literal('notice'), notice: serverNoticeSchema }),
  z.object({ type: z.literal('backup-done'), id: z.number().int(), file: z.string() }),
  z.object({ type: z.literal('overlay-urls'), id: z.number().int(), urls: z.array(overlayUrlSchema) }),
  z.object({ type: z.literal('request-failed'), id: z.number().int(), message: z.string() }),
]);
export type ServerProcessMessage = z.infer<typeof serverProcessMessageSchema>;

/**
 * To the server: stop everything (chat, overlays, database) and exit; write a database backup; or list the overlay
 * URLs. Requests carry an `id` that the answer repeats.
 */
export const serverControlMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('shutdown') }),
  z.object({ type: z.literal('backup'), id: z.number().int(), label: backupLabelSchema }),
  z.object({ type: z.literal('overlay-urls'), id: z.number().int() }),
]);
export type ServerControlMessage = z.infer<typeof serverControlMessageSchema>;
