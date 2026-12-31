import { z } from 'zod';

/** The last finished stream of a channel; null when there is none to show. */
export const streamSummarySchema = z.object({
  summary: z.object({
    startedAt: z.number(),
    endedAt: z.number(),
    chatters: z.array(z.object({ name: z.string(), messages: z.number() })),
    winners: z.array(z.object({ prize: z.string(), name: z.string(), people: z.number() })),
    requester: z.object({ name: z.string(), songs: z.number() }).nullable(),
  }).nullable(),
});

export type StreamSummaryAnswer = z.infer<typeof streamSummarySchema>;
export type StreamSummary = NonNullable<StreamSummaryAnswer['summary']>;
