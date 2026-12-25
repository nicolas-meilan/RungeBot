import { z } from 'zod';
import { createCommandSchema } from './channels';
import { overlayTriggerInputSchema } from './overlay';

/*
 * The AI helper of the panel, /api/channels/:channelId/ai-helper (broadcaster only): a conversation that
 * sets up the channel. It exists while aiHelperEnabled is on and the channel has an aiUrl. The server
 * keeps it in memory; GET answers it, and every write answers it whole.
 */

const item = {
  kind: z.enum(['command', 'reaction', 'event', 'timer', 'list', 'alert']),
  /** An alias without !, the first phrase of a reaction, an event key or reward title, or a name. */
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
  /** A ready-made command the panel offered, not one the model wrote. */
  readyMade: z.boolean().optional(),
  status: z.enum(['pending', 'accepted', 'cancelled']),
});
export type AiHelperConfirmation = z.infer<typeof aiHelperConfirmationSchema>;

export const aiHelperMessageSchema = z.object({
  id: z.string(),
  role: z.enum(['user', 'assistant']),
  text: z.string(),
  results: z.array(aiHelperResultSchema),
  confirmations: z.array(aiHelperConfirmationSchema),
  /** The page of the panel where what they asked for is done. */
  page: z.enum(['giveaways']).optional(),
  /** Why the answer is missing or cut. What `results` says was done, was done. */
  error: z.enum(['context', 'rate-limit', 'key', 'url', 'timeout', 'unavailable', 'incomplete', 'not-saved']).optional(),
});
export type AiHelperMessage = z.infer<typeof aiHelperMessageSchema>;

/** GET, and the answer of POST /messages, POST /confirmations/:id, and DELETE (start over). */
export const aiHelperConversationSchema = z.object({ messages: z.array(aiHelperMessageSchema) });
export type AiHelperConversation = z.infer<typeof aiHelperConversationSchema>;

export const AI_HELPER_MAX_TEXT_LENGTH = 2000;
export const AI_HELPER_MAX_PRESETS = 12;
export const AI_HELPER_MAX_READY_MADE = 8;

/** A ready-made command of the panel that may be what the message asks for, fitted to the channel's commands. */
export const aiHelperPresetSchema = z.object({
  id: z.string().min(1).max(50),
  /** The part of the message it may be what is asked in. */
  part: z.string().min(1).max(AI_HELPER_MAX_TEXT_LENGTH),
  command: createCommandSchema,
  /** The ones it calls. Those the channel has (by name) are not created again. */
  subcommands: z.array(createCommandSchema).max(5),
  /** What the person reads when it is used: what it does and what it needs, in the language of the message. */
  note: z.string().max(1000),
  /** How much the words of that part point to it. */
  score: z.number().min(0),
  /** That part gives its name and says nothing else: the model is not asked. */
  exact: z.boolean(),
  /** With one for each part, the message asks for nothing else: the answer is done. */
  whole: z.boolean(),
  /** The channel already has it, with this name. */
  saved: z.boolean(),
});
export type AiHelperPreset = z.infer<typeof aiHelperPresetSchema>;

/** What the panel already has for a Twitch event the message speaks of: the model may use it as it is instead of writing its own. */
export const aiHelperReadyMadeSchema = z.object({
  event: z.string().min(1).max(50),
  /** What the bot says. */
  action: z.string().min(1).max(1000).optional(),
  /** What the overlay shows. */
  alert: overlayTriggerInputSchema.optional(),
});
export type AiHelperReadyMade = z.input<typeof aiHelperReadyMadeSchema>;

/** POST /messages */
export const aiHelperSendSchema = z.object({
  text: z.string().min(1).max(AI_HELPER_MAX_TEXT_LENGTH),
  /** Up to three for each part, the likeliest first. The presets live in the panel: the server only knows these. */
  presets: z.array(aiHelperPresetSchema).max(AI_HELPER_MAX_PRESETS).optional(),
  readyMade: z.array(aiHelperReadyMadeSchema).max(AI_HELPER_MAX_READY_MADE).optional(),
});
export type AiHelperSend = z.infer<typeof aiHelperSendSchema>;

/** POST /confirmations/:id */
export const aiHelperConfirmSchema = z.object({ accept: z.boolean() });
export type AiHelperConfirm = z.infer<typeof aiHelperConfirmSchema>;
