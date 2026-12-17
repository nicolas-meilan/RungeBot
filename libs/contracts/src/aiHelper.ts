import { z } from 'zod';

/*
 * The AI helper of the panel, /api/channels/:channelId/ai-helper (broadcaster only): a conversation that
 * sets up the channel. It exists while aiHelperEnabled is on and the channel has an aiUrl. The server
 * keeps it in memory; GET answers it, and every write answers it whole.
 */

const item = {
  kind: z.enum(['command', 'event', 'timer', 'list', 'alert']),
  /** An alias without !, an event key or reward title, or a name. */
  name: z.string(),
  /** What the event, or the trigger of the alert, is. */
  source: z.enum(['command', 'eventsub', 'powerup']).optional(),
};

/** Something the helper saved or removed. The server says it, not the model. */
export const aiHelperResultSchema = z.object({ ...item, action: z.enum(['created', 'updated', 'removed']) });
export type AiHelperResult = z.infer<typeof aiHelperResultSchema>;

/** A change that is not made until the person accepts it. */
export const aiHelperConfirmationSchema = z.object({
  ...item,
  id: z.string(),
  change: z.enum(['create', 'replace', 'remove']),
  detail: z.string().optional(),
  /** What is saved with it, because it uses it. */
  also: z.array(z.object(item)).optional(),
  status: z.enum(['pending', 'accepted', 'cancelled']),
});
export type AiHelperConfirmation = z.infer<typeof aiHelperConfirmationSchema>;

export const aiHelperMessageSchema = z.object({
  id: z.string(),
  role: z.enum(['user', 'assistant']),
  text: z.string(),
  results: z.array(aiHelperResultSchema),
  confirmations: z.array(aiHelperConfirmationSchema),
  /** Why the answer is missing or cut. What `results` says was done, was done. */
  error: z.enum(['context', 'rate-limit', 'key', 'url', 'timeout', 'unavailable', 'incomplete', 'not-saved']).optional(),
});
export type AiHelperMessage = z.infer<typeof aiHelperMessageSchema>;

/** GET, and the answer of POST /messages, POST /confirmations/:id, and DELETE (start over). */
export const aiHelperConversationSchema = z.object({ messages: z.array(aiHelperMessageSchema) });
export type AiHelperConversation = z.infer<typeof aiHelperConversationSchema>;

export const AI_HELPER_MAX_TEXT_LENGTH = 2000;

/** POST /messages */
export const aiHelperSendSchema = z.object({ text: z.string().min(1).max(AI_HELPER_MAX_TEXT_LENGTH) });
export type AiHelperSend = z.infer<typeof aiHelperSendSchema>;

/** POST /confirmations/:id */
export const aiHelperConfirmSchema = z.object({ accept: z.boolean() });
export type AiHelperConfirm = z.infer<typeof aiHelperConfirmSchema>;
