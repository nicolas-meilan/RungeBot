import { z } from 'zod';

/**
 * Messages between the embedded server (apps/server embedded.ts, a child process) and the process that
 * started it (the desktop app's main process, or a Node fork in tests). Neither side imports the other.
 */

/** Why the server could not start. */
export const SERVER_START_FAILURES = ['config', 'port-in-use', 'database', 'unknown'] as const;
export const serverStartFailureSchema = z.enum(SERVER_START_FAILURES);
export type ServerStartFailure = z.infer<typeof serverStartFailureSchema>;

/** From the server: it is listening (`url` is undefined in `bot` mode), it could not start, or it stopped after a shutdown. */
export const serverProcessMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready'), url: z.string().optional(), channels: z.array(z.string()) }),
  z.object({ type: z.literal('failed'), reason: serverStartFailureSchema, message: z.string() }),
  z.object({ type: z.literal('stopped') }),
]);
export type ServerProcessMessage = z.infer<typeof serverProcessMessageSchema>;

/** To the server: stop everything (chat, overlays, database) and exit. */
export const serverControlMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('shutdown') }),
]);
export type ServerControlMessage = z.infer<typeof serverControlMessageSchema>;
