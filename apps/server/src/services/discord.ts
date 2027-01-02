import type { ChannelDiscord } from '@runge-bot/core/domain/discord';
import type { Repositories } from '@runge-bot/core/domain/ports';
import logger from '@runge-bot/core/utils/logger';

const USERNAME = 'RungeBot';
const AVATAR_URL = 'https://rungebot.app/logo.png';
const MAX_CONTENT_LENGTH = 2_000;
const TIMEOUT_MS = 10_000;
const CHECK_TIMEOUT_MS = 5_000;
/** Discord's code for a webhook that was deleted. */
const UNKNOWN_WEBHOOK = 10_015;
/** Posts that wait for one webhook while Discord asks to slow down; beyond them, new ones are dropped. */
const MAX_WAITING = 500;
const MAX_ATTEMPTS = 3;

/** Only mentions that the streamer wrote arrive as mentions (the core shows every other one as text). */
const message = (content: string) => ({
  username: USERNAME,
  avatar_url: AVATAR_URL,
  content: [...content].slice(0, MAX_CONTENT_LENGTH).join(''),
  allowed_mentions: { parse: ['everyone', 'roles', 'users'] },
});

const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms).unref(); });

/** One try after another while Discord answers 429, as long as it says. False when it does not take the post. */
const send = async (webhook: string, body: () => { body: string | FormData; headers?: Record<string, string> }): Promise<boolean> => {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const response = await fetch(webhook, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS), ...body() });
    if (response.ok) return true;
    if (response.status !== 429 || attempt === MAX_ATTEMPTS) {
      logger.warn(`Discord did not take the message (${response.status}).`);
      return false;
    }
    const { retry_after: seconds } = await response.json().catch(() => ({})) as { retry_after?: number };
    await wait(Math.min(Number(seconds) || 1, 60) * 1000);
  }
  return false;
};

const queues = new Map<string, { last: Promise<boolean>; waiting: number }>();

/** Posts of a webhook go one at a time, in order. */
const enqueue = (webhook: string, work: () => Promise<boolean>): Promise<boolean> => {
  const queue = queues.get(webhook) ?? { last: Promise.resolve(true), waiting: 0 };
  if (queue.waiting >= MAX_WAITING) return Promise.resolve(false);
  queue.waiting += 1;
  queue.last = queue.last.then(work).catch((error: unknown) => {
    logger.warn(`Could not post in Discord: ${error instanceof Error ? error.message : 'unknown error'}`);
    return false;
  }).finally(() => {
    queue.waiting -= 1;
    if (!queue.waiting) queues.delete(webhook);
  });
  queues.set(webhook, queue);
  return queue.last;
};

export const postDiscordMessage = (webhook: string, content: string): Promise<boolean> => (
  enqueue(webhook, () => send(webhook, () => ({
    body: JSON.stringify(message(content)), headers: { 'Content-Type': 'application/json' },
  })))
);

export const postDiscordPicture = (webhook: string, content: string, png: Buffer, fileName: string): Promise<boolean> => (
  enqueue(webhook, () => send(webhook, () => {
    const form = new FormData();
    form.set('payload_json', JSON.stringify(message(content)));
    form.set('files[0]', new Blob([new Uint8Array(png)], { type: 'image/png' }), fileName);
    return { body: form };
  }))
);

/** Only when Discord says it does not exist: a failure of the network or of Discord says nothing about it. */
export const isDiscordWebhookDeleted = async (webhook: string): Promise<boolean> => {
  try {
    const response = await fetch(webhook, { redirect: 'error', signal: AbortSignal.timeout(CHECK_TIMEOUT_MS) });
    return response.status === 404 && ((await response.json()) as { code?: number }).code === UNKNOWN_WEBHOOK;
  } catch {
    return false;
  }
};

export const createChannelDiscord = (repos: Pick<Repositories, 'discord'>, channelId: number): ChannelDiscord => {
  /** Keeps the order of the posts while their webhook is read. */
  let previous: Promise<unknown> = Promise.resolve();
  return {
    post: ({ text, ...target }) => {
      previous = previous.then(async () => {
        const webhook = await repos.discord.getPostWebhook(channelId, target);
        if (webhook) void postDiscordMessage(webhook, text);
      }).catch((error: unknown) => logger.error('Could not read the Discord channel:', error));
    },
  };
};
