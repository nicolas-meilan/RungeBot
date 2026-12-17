import { randomUUID } from 'crypto';
import { isHttpRequestError, type HttpClient } from '../../domain/http';
import logger from '../../utils/logger';
import {
  AiContextLimitError, AiHttpError, AiUnexpectedAnswerError, createAiModelCache, logAiRequestError, requestAiToolCompletion, type AiModelCache, type AiToolCall, type AiToolMessage,
} from '../aiService/aiClient';
import { getAiSettings, type AiOptions } from '../aiService/aiConfig';
import { AI_HELPER_TOOLS, getAiHelperPrompt, type AiHelperTopic } from './prompt';
import { isExplainedError, itemKey, runAiHelperTool, type AiHelperChange, type AiHelperChannel } from './tools';
import {
  AiHelperRequestError, type AiHelperConfirmation, type AiHelperErrorCode, type AiHelperItem, type AiHelperKind, type AiHelperMessage, type AiHelperResult,
} from './types';

/** Messages of a conversation that are kept: what the panel shows and what the model remembers. */
export const AI_HELPER_MAX_MESSAGES = 20;
/** A conversation nobody used for this long is forgotten. */
export const AI_HELPER_IDLE_MS = 2 * 60 * 60 * 1000;
export const AI_HELPER_MAX_TEXT_LENGTH = 2000;
/** Requests to the model for one message: each one may run several tools. */
const MAX_STEPS = 12;
/** A person waits for the answer, and the model of a home computer takes long: the chat's timeout would be too short. */
const MIN_TIMEOUT_MS = 120_000;
/** Free plans allow so few tokens per minute that one answer may spend them: it goes on when there are more. */
/** The same mistake this many times: it is not going to fix it, and each try costs. */
const MAX_SAME_MISTAKE = 3;
/** Goes with what the person just wrote, where small models still notice it. */
const REMINDER = '(If this asks to make, change, or remove something, call the tools now: announcing it or saying it is done does nothing. Write everything in the language of this message.)';
const MAX_RATE_LIMIT_WAITS = 4;
const MAX_WAIT_MS = 60_000;
/** For servers that do not say how long. */
const DEFAULT_WAIT_MS = 15_000;
/** Things done that the model is reminded of. */
const MAX_DONE = 30;

/** The channel the helper works on: the bot does not need to run it. */
export interface AiHelperTarget extends AiHelperChannel {
  http: HttpClient;
}

interface Conversation {
  messages: AiHelperMessage[];
  /** The changes that wait for the person, by confirmation ID. */
  changes: Map<string, AiHelperChange>;
  /** What was done, for the model: the tools it used are not kept, to spend fewer tokens. */
  done: string[];
  models: AiModelCache;
  lastUsedAt: number;
  busy: boolean;
}

export interface AiHelperOptions {
  ai: AiOptions;
  /** Called after each change of a channel, to show it and apply it. It must not reject. */
  onChanged: (channelId: number, kind: AiHelperKind) => Promise<void>;
}

/** Whether the panel of this channel offers the helper: it is on, and there is an AI server to ask. */
export const isAiHelperEnabled = (channel: Pick<AiHelperTarget, 'id' | 'repos'>): boolean => {
  const { aiUrl, aiHelperEnabled } = channel.repos.channelSettings.getChannelSettings(channel.id);
  return aiHelperEnabled && aiUrl !== '';
};

const isAiServerError = (error: unknown): boolean => (
  error instanceof AiContextLimitError || error instanceof AiHttpError || error instanceof AiUnexpectedAnswerError || isHttpRequestError(error)
);

const errorCodeOf = (error: unknown): AiHelperErrorCode => {
  if (error instanceof AiContextLimitError) return 'context';
  if (error instanceof AiUnexpectedAnswerError) return 'url';
  if (error instanceof AiHttpError) {
    if (error.status === 404) return 'url';
    if (error.status === 429) return 'rate-limit';
    if (error.status === 413) return 'context';
    return error.status === 401 || error.status === 403 ? 'key' : 'unavailable';
  }
  return isHttpRequestError(error) && error.timedOut ? 'timeout' : 'unavailable';
};

/** How long the server asks to wait, as Groq and OpenAI write it: "try again in 547.5ms", "4.6s", "1m2.5s", "2h3m". */
const rateLimitWaitMs = (data: unknown): number => {
  const written = /try again in ((?:[\d.]+(?:ms|h|m|s)\s*)+)/i.exec(JSON.stringify(data) ?? '')?.[1];
  if (!written) return DEFAULT_WAIT_MS;
  const units: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 };
  return [...written.matchAll(/([\d.]+)(ms|h|m|s)/gi)].reduce((total, [, amount, unit]) => total + Number(amount) * units[unit.toLowerCase()], 0);
};

/** Asks, and waits when the server says there were too many requests. A wait of hours is a daily limit: that one is for the person to know. */
const askPatiently = async <T>(ask: () => Promise<T>): Promise<T> => {
  for (let waits = 0; ; waits += 1) {
    try {
      return await ask();
    } catch (error) {
      const waitMs = error instanceof AiHttpError && error.status === 429 ? rateLimitWaitMs(error.data) : Infinity;
      if (waits >= MAX_RATE_LIMIT_WAITS || waitMs > MAX_WAIT_MS) throw error;
      logger.info(`The AI helper waits ${Math.ceil(waitMs / 1000)} s: the AI server has a limit of requests`);
      // A little more, so it does not arrive just before.
      await new Promise((resolve) => { setTimeout(resolve, waitMs * 1.1); });
    }
  }
};

const newMessage = (role: AiHelperMessage['role'], text: string): AiHelperMessage => ({
  id: randomUUID(), role, text, results: [], confirmations: [],
});

const describeItem = ({ kind, name }: AiHelperItem): string => `${kind} ${name}`;

/**
 * The AI helper of the panel: one conversation per channel, in memory, so it starts over with the
 * server. It asks the channel's AI server and runs the tools it picks until it has an answer.
 */
export class AiHelper {
  private readonly conversations = new Map<number, Conversation>();

  constructor(private readonly options: AiHelperOptions) {}

  getMessages(channelId: number): AiHelperMessage[] {
    this.forgetIdle();
    return this.conversations.get(channelId)?.messages ?? [];
  }

  /** Starts over. What a message still being answered saves is saved anyway. */
  clear(channelId: number): void {
    this.conversations.delete(channelId);
  }

  /** Answers a message; the failures of the AI server are part of the answer (`error`). */
  async send(channel: AiHelperTarget, rawText: string): Promise<AiHelperMessage[]> {
    const text = rawText.trim();
    if (!text || text.length > AI_HELPER_MAX_TEXT_LENGTH) {
      throw new AiHelperRequestError(`The message must have between 1 and ${AI_HELPER_MAX_TEXT_LENGTH} characters.`);
    }
    if (!isAiHelperEnabled(channel)) throw new AiHelperRequestError('The AI helper is off in this channel.');
    const conversation = this.open(channel.id);
    return this.whileBusy(conversation, async () => {
      // What was left waiting is no longer what the person talks about.
      this.cancelPending(conversation);
      conversation.messages.push(newMessage('user', text));
      const answer = newMessage('assistant', '');
      try {
        await this.answer(channel, conversation, answer);
      } catch (error) {
        answer.error = errorCodeOf(error);
        if (isAiServerError(error)) logAiRequestError(error, this.options.ai);
        else logger.error('The AI helper failed:', error);
      }
      conversation.messages.push(answer);
      conversation.messages.splice(0, conversation.messages.length - AI_HELPER_MAX_MESSAGES);
      return conversation.messages;
    });
  }

  /** Applies or drops a change that waited for the person. */
  async confirm(channel: AiHelperTarget, confirmationId: string, accept: boolean): Promise<AiHelperMessage[]> {
    const conversation = this.open(channel.id);
    return this.whileBusy(conversation, async () => {
      const change = conversation.changes.get(confirmationId);
      const message = conversation.messages.find(({ confirmations }) => confirmations.some(({ id }) => id === confirmationId));
      const confirmation = message?.confirmations.find(({ id }) => id === confirmationId);
      if (!change || !message || !confirmation) throw new AiHelperRequestError('This change is no longer waiting. Ask for it again.');
      if (accept) {
        try {
          await this.record(channel.id, conversation, message, await change.apply());
        } catch (error) {
          // The channel changed since: say what is wrong and keep the change, which may still be possible.
          if (isExplainedError(error)) throw new AiHelperRequestError(error.message);
          throw error;
        }
      } else {
        this.remember(conversation, `The person cancelled: ${change.change} ${describeItem(change.item)}`);
      }
      conversation.changes.delete(confirmationId);
      confirmation.status = accept ? 'accepted' : 'cancelled';
      return conversation.messages;
    });
  }

  private async answer(channel: AiHelperTarget, conversation: Conversation, answer: AiHelperMessage): Promise<void> {
    const system = getAiHelperPrompt({
      broadcaster: channel.broadcaster,
      prefix: channel.repos.channelSettings.getChannelSettings(channel.id).commandPrefix,
      done: conversation.done,
    });
    const messages: AiToolMessage[] = [
      { role: 'system', content: system },
      ...conversation.messages.filter(({ text }) => text).map(({ role, text }) => ({ role, content: text })),
    ];
    const asked = messages[messages.length - 1];
    asked.content = `${REMINDER}\n\n${asked.content}`;
    // What was asked to be saved and is still wrong: the model may say it is done.
    const failed = new Set<string>();
    const created = new Set<string>();
    const mistakes = new Map<string, number>();
    const wrong: Array<{ call: AiToolCall; answer: AiToolMessage }> = [];
    let stuck = false;
    let insisted = false;
    let known = new Set<AiHelperTopic>();
    let saved = new Set<string>();
    const ai = { ...this.options.ai, timeoutMs: Math.max(this.options.ai.timeoutMs, MIN_TIMEOUT_MS) };
    const said = conversation.messages.filter(({ role }) => role === 'user').map(({ text }) => text).join('\n');
    for (let step = 0; step < MAX_STEPS && !stuck; step += 1) {
      const { content, toolCalls } = await askPatiently(() => requestAiToolCompletion(channel, conversation.models, messages, AI_HELPER_TOOLS, ai));
      if (!toolCalls.length && failed.size && !insisted) {
        // It says it is done, or gives up, and something was not saved.
        insisted = true;
        messages.push({ role: 'assistant', content: content || '...' }, {
          role: 'user', content: `Not saved yet: ${[...failed].map((name) => name.replace('save_', '')).join(', ')}. Call the tool again, corrected. If it cannot be done, tell me what is missing, in my language.`,
        });
        continue;
      }
      if (!toolCalls.length && !step && !content.includes('?')) {
        // It may only say that it did it. An answer to a question stays as it is.
        answer.text = content;
        messages.push({ role: 'assistant', content: content || '...' }, {
          role: 'user', content: 'Nothing was done: you called no tool. Call the tools now for what I asked. Only if I asked for no change, answer OK.',
        });
        continue;
      }
      if (!toolCalls.length) {
        // What it said first answered the question.
        if (step === 1 && answer.text) return;
        answer.text = content;
        if (!content && !answer.results.length && !answer.confirmations.length) answer.error = 'incomplete';
        else if (failed.size) answer.error = 'not-saved';
        return;
      }
      answer.text = '';
      messages.push({ role: 'assistant', content: content || null, tool_calls: toolCalls });
      // One at a time and in order: a timer may call the command saved just before it.
      const read = new Set(known);
      for (const call of toolCalls) {
        // A small model may send the same until the steps run out.
        const sent = `${call.function.name} ${call.function.arguments}`;
        if (saved.has(sent)) {
          messages.push({ role: 'tool', tool_call_id: call.id, content: 'It is already saved exactly like this. If nothing else is missing, answer the person.' });
          continue;
        }
        const outcome = await runAiHelperTool({ ...channel, said, created, known }, call.function.name, call.function.arguments);
        outcome.read?.forEach((topic) => read.add(topic));
        const answered: AiToolMessage = { role: 'tool', tool_call_id: call.id, content: outcome.answer };
        messages.push(answered);
        if (outcome.answer.startsWith('ERROR')) {
          const times = (mistakes.get(sent) ?? 0) + 1;
          mistakes.set(sent, times);
          stuck = times >= MAX_SAME_MISTAKE;
          // It copies what it wrote before: without those tries it has to write it again.
          if (times > 1) {
            for (const earlier of wrong.splice(0)) {
              earlier.call.function = { ...earlier.call.function, arguments: '{}' };
              earlier.answer.content = 'ERROR';
            }
            call.function = { ...call.function, arguments: '{}' };
            answered.content = `${outcome.answer} You sent exactly the same again. Forget that version and write a much simpler one.`;
          }
          wrong.push({ call, answer: answered });
        }
        if (outcome.result || outcome.change || outcome.asks) failed.delete(call.function.name);
        else if (call.function.name.startsWith('save_')) failed.add(call.function.name);
        for (const result of outcome.also ?? []) {
          created.add(itemKey(result));
          await this.record(channel.id, conversation, answer, result);
        }
        if (outcome.result) {
          // Another version of something may go back to an earlier one.
          saved = new Set([...saved].filter((earlier) => !earlier.startsWith(`${call.function.name} `))).add(sent);
          if (outcome.result.action === 'created') created.add(itemKey(outcome.result));
          await this.record(channel.id, conversation, answer, outcome.result);
        }
        if (outcome.change) this.ask(conversation, answer, outcome.change);
      }
      known = read;
    }
    if (stuck) {
      answer.error = 'not-saved';
      return;
    }
    logger.warn(`The AI helper stopped after ${MAX_STEPS} requests (aiModel ${getAiSettings(channel).aiModel || 'default'})`);
    answer.error = 'incomplete';
  }

  private async record(channelId: number, conversation: Conversation, message: AiHelperMessage, result: AiHelperResult): Promise<void> {
    // Corrected in the same answer: for the person it is still the one thing that was created.
    if (!message.results.some((earlier) => itemKey(earlier) === itemKey(result) && earlier.action !== 'removed' && result.action === 'updated')) {
      message.results.push(result);
      this.remember(conversation, `${result.action} ${describeItem(result)}`);
    }
    await this.options.onChanged(channelId, result.kind);
  }

  private ask(conversation: Conversation, message: AiHelperMessage, change: AiHelperChange): void {
    const confirmation: AiHelperConfirmation = {
      ...change.item, id: randomUUID(), change: change.change, ...(change.detail ? { detail: change.detail } : {}), status: 'pending',
    };
    // The model may correct a change it just asked for: only the last one counts.
    const repeated = message.confirmations.findIndex(({ kind, name, source }) => (
      kind === confirmation.kind && name === confirmation.name && source === confirmation.source
    ));
    if (repeated >= 0) conversation.changes.delete(message.confirmations.splice(repeated, 1)[0].id);
    message.confirmations.push(confirmation);
    conversation.changes.set(confirmation.id, change);
  }

  private cancelPending(conversation: Conversation): void {
    conversation.changes.clear();
    for (const { confirmations } of conversation.messages) {
      for (const confirmation of confirmations) if (confirmation.status === 'pending') confirmation.status = 'cancelled';
    }
  }

  private remember(conversation: Conversation, line: string): void {
    conversation.done.push(`- ${line}`);
    conversation.done.splice(0, conversation.done.length - MAX_DONE);
  }

  private open(channelId: number): Conversation {
    this.forgetIdle();
    const open = this.conversations.get(channelId);
    if (open) return open;
    const conversation: Conversation = {
      messages: [], changes: new Map(), done: [], models: createAiModelCache(), lastUsedAt: Date.now(), busy: false,
    };
    this.conversations.set(channelId, conversation);
    return conversation;
  }

  private async whileBusy<T>(conversation: Conversation, work: () => Promise<T>): Promise<T> {
    if (conversation.busy) throw new AiHelperRequestError('The AI helper is still answering.');
    conversation.busy = true;
    try {
      return await work();
    } finally {
      conversation.busy = false;
      conversation.lastUsedAt = Date.now();
    }
  }

  private forgetIdle(): void {
    const limit = Date.now() - AI_HELPER_IDLE_MS;
    for (const [channelId, { busy, lastUsedAt }] of this.conversations) {
      if (!busy && lastUsedAt < limit) this.conversations.delete(channelId);
    }
  }
}
