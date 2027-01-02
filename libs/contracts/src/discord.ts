import { z } from 'zod';

/** What a command or an event posts in Discord. */
export const discordConfigSchema = z.object({
  message: z.string().max(2_000).optional(),
  channelId: z.number().int().positive().optional(),
  /** Finds the channel in another installation; while none has it, nothing is posted. */
  channelName: z.string().max(100).optional(),
});
export type DiscordConfig = z.infer<typeof discordConfigSchema>;

/** GET /discord: the saved channels (never their address) and the settings. */
export const discordSchema = z.object({
  channels: z.array(z.object({ id: z.number().int(), name: z.string() })),
  shareSummary: z.boolean(),
  /** Of what RungeBot writes for Discord; none until a channel is connected. */
  language: z.enum(['en', 'es']).optional(),
  summaryChannelId: z.number().int().optional(),
  shareWinners: z.boolean(),
  shareQuiet: z.boolean(),
  winnerMessage: z.string().optional(),
  summaryMessage: z.string().optional(),
  winnerChannelId: z.number().int().optional(),
});
/** GET /discord/deleted: the saved channels whose webhook Discord says does not exist anymore. */
export const deletedDiscordSchema = z.object({ deleted: z.array(z.number().int()) });
export type DeletedDiscord = z.infer<typeof deletedDiscordSchema>;

export type Discord = z.infer<typeof discordSchema>;

const WEBHOOK = /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/;

/** POST /discord/channels */
export const addDiscordChannelSchema = z.object({
  name: z.string().trim().min(1).max(100),
  url: z.string().trim().regex(WEBHOOK, 'Paste the webhook URL that Discord gives for a channel.'),
  /** The panel's: the language of Discord until another one is chosen. */
  language: z.enum(['en', 'es']).optional(),
});
export type AddDiscordChannel = z.infer<typeof addDiscordChannelSchema>;

/** Of the streamer's own messages: the winner's and the one of the summary. */
export const MAX_DISCORD_MESSAGE_LENGTH = 500;

/** PUT /discord: only what changes. */
export const saveDiscordSchema = z.object({
  shareSummary: z.boolean().optional(),
  /** Of what RungeBot writes for Discord: pictures and default messages. */
  language: z.enum(['en', 'es']).optional(),
  summaryChannelId: z.number().int().positive().optional(),
  shareWinners: z.boolean().optional(),
  shareQuiet: z.boolean().optional(),
  winnerMessage: z.string().max(MAX_DISCORD_MESSAGE_LENGTH).optional(),
  summaryMessage: z.string().max(MAX_DISCORD_MESSAGE_LENGTH).optional(),
  winnerChannelId: z.number().int().positive().optional(),
});
export type SaveDiscord = z.infer<typeof saveDiscordSchema>;

/** POST /discord/test */
export const testDiscordSchema = z.object({ channelId: z.number().int().optional(), message: z.string().min(1).max(500) });
