import { z } from 'zod';

const person = { twitchId: z.string(), name: z.string() };

/** One finished stream of a channel (0 is the last one) and how many there are; null when there is none to show. */
export const streamSummarySchema = z.object({
  at: z.number(),
  total: z.number(),
  summary: z.object({
    startedAt: z.number(),
    endedAt: z.number(),
    messages: z.number(),
    people: z.number(),
    followers: z.number(),
    subs: z.number(),
    chatters: z.array(z.object({ ...person, messages: z.number() })),
    winner: z.object({ twitchId: z.string().nullable(), name: z.string(), prize: z.string(), people: z.number() }).nullable(),
    giveaways: z.number(),
    requester: z.object({ ...person, songs: z.number() }).nullable(),
    raids: z.object({ count: z.number(), top: z.object({ ...person, viewers: z.number() }) }).nullable(),
  }).nullable(),
  /** The profile pictures of who is in the summary, by Twitch ID, as data URLs. Only when asked for. */
  photos: z.record(z.string(), z.string()),
});

export type StreamSummaryAnswer = z.infer<typeof streamSummarySchema>;
export type StreamSummary = NonNullable<StreamSummaryAnswer['summary']>;
