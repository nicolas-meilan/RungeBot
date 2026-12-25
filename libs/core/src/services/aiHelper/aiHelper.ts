import { randomUUID } from 'crypto';
import type { NewChatCommand } from '../../domain/commands';
import { isHttpRequestError, type HttpClient } from '../../domain/http';
import logger from '../../utils/logger';
import {
  AiContextLimitError, AiHttpError, AiUnexpectedAnswerError, createAiModelCache, logAiRequestError, requestAiToolCompletion, type AiModelCache, type AiToolCall, type AiToolMessage,
} from '../aiService/aiClient';
import { getAiSettings, type AiOptions } from '../aiService/aiConfig';
import { changeOfPreset, choosePreset, findTwin, presetChanges, writesPreset, type AiHelperPreset } from './presets';
import { languageOf } from './language';
import { AI_HELPER_REFERENCE, AI_HELPER_TOOLS, getAiHelperPrompt, type AiHelperTopic } from './prompt';
import { hasLink, linksOf } from './templateCheck';
import { isExplainedError, itemKey, runAiHelperTool, type AiHelperChange, type AiHelperChannel, type AiHelperToolOutcome } from './tools';
import {
  AiHelperRequestError, type AiHelperConfirmation, type AiHelperErrorCode, type AiHelperItem, type AiHelperKind, type AiHelperMessage, type AiHelperReadyMade, type AiHelperResult,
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
/** The same mistake this many times: it is not going to fix it, and each try costs. */
const MAX_SAME_MISTAKE = 3;
/** The same answer to what it writes, however it writes it. */
const MAX_SAME_ERROR = 4;
/** Goes with what the person just wrote, where small models still notice it. */
const reminder = (language: string): string => `(If this asks to make, change, or remove something, call the tools now: announcing it or saying it is done does nothing. If it is not about RungeBot or the stream, only say that you cannot help with it. Write everything in ${language}.)`;
/** Free plans allow so few tokens per minute that one answer may spend them: it goes on when there are more. */
/** Times it is told that something is missing, when it says that it finished. */
const MAX_REMINDERS = 2;
/** What people call the alerts, in the languages of the panel. */
const ASKS_FOR_ALERT = /\b(?:overlay|html|css|obs|alerta|alert|pantalla|on (?:the )?screen)\b/i;
const ASKS_FOR_MUSIC = /\b(?:canci[oó]n(?:es)?|temas? musical(?:es)?|m[uú]sica|songs?|music|playlist)\b/i;
/** What is done in Giveaways and not with commands. */
const ASKS_FOR_GIVEAWAY = /\b(?:sorte(?:o|os|ar|a|as|en|amos|emos)|rifas?|rifar|giveaways?|raffles?)\b/i;
/** The person says the text or the look: what the panel has ready-made may not be it. */
const SAYS_OWN = /["“«:#]|\b(?:dig[ao]\w*|says?|saying|text\w*|color\w*|html|css|estilo|style)\b/i;
const SAYS_EVERYONE = /\b(?:tod[oa]s|cualquiera|la gente|los viewers|(?:los )?espectadores|every(?:one|body)|any(?:one|body)|viewers|people)\b/i;
/** What the text styles do not do. */
const WANTS_MOTION = /anima|movimiento|que se mueva|parpade|\bmov(?:es|ing|ement)\b|flash|blink|bounc/i;
/** Commands named in a message. */
const NAMED_COMMAND = /(?<![\p{L}\p{N}_!])!([a-z0-9_]+)/giu;
const MAX_RATE_LIMIT_WAITS = 4;
const MAX_WAIT_MS = 60_000;
/** For servers that do not say how long. */
const DEFAULT_WAIT_MS = 15_000;
/** Things done that the model is reminded of. */
const MAX_DONE = 30;

/** Goes with what was saved. Quoting the message here makes some models repeat it. */
const answerNote = (language: string): string => `\n(If nothing is missing, now tell the person what you did: short, without {...}, in ${language}.)`;

/** The channel the helper works on: the bot does not need to run it. */
export interface AiHelperTarget extends AiHelperChannel {
  http: HttpClient;
}

interface PendingChange extends AiHelperChange {
  /** What uses the command it saves, in order: it is saved right after. */
  attached: AiHelperChange[];
}

interface Conversation {
  messages: AiHelperMessage[];
  /** The changes that wait for the person, by confirmation ID. */
  changes: Map<string, PendingChange>;
  /** What was done, for the model: the tools it used are not kept, to spend fewer tokens. */
  done: string[];
  /** The ready-made commands the person said no to, which are not offered again. */
  declined: Set<string>;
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
    // Groq says 413 when one request is over its tokens per minute, whatever the context of the model is; others, 400.
    if (error.status === 413 || (error.status === 400 && /context (?:length|size|window)|too large/i.test(JSON.stringify(error.data) ?? ''))) return 'context';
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

/** The ready-made events and alerts, for the model. Only with a message that speaks of them: the rest spends nothing. */
const describeReadyMade = (readyMade: AiHelperReadyMade[]): string => (readyMade.length ? `(Ready-made, only if this asks for them and does not say the text or the look:
${readyMade.flatMap(({ event, action, alert }) => [
    ...(action ? [`- save_event {"source":"event","event":"${event}","ready":true}: the bot writes in the chat ${action}`] : []),
    ...(alert ? [`- save_alert {"source":"event","name":"${event}","ready":true}: an animated alert on the screen, with sound, that thanks them`] : []),
  ]).join('\n')}
They need no topic. In the chat, on the screen, or both: only what this asks for.)\n` : '');

/** What the message is about is there from the start: asking for it would spend a whole request, which free plans count by the minute. */
const topicsOf = (text: string, readyMade: AiHelperReadyMade[]): AiHelperTopic[] => {
  const music: AiHelperTopic[] = ASKS_FOR_MUSIC.test(text) ? ['music'] : [];
  // Its battle shows in the overlay: that asks for no alert.
  if (ASKS_FOR_GIVEAWAY.test(text)) return [...music, 'giveaways'];
  if (!ASKS_FOR_ALERT.test(text) || (readyMade.some(({ alert }) => alert) && !SAYS_OWN.test(text))) return music;
  return [...music, 'alerts', ...(readyMade.length ? ['events' as const] : [])];
};

/** The new commands that wait for the person, by alias. */
const pendingCommands = ({ changes }: Conversation): Map<string, NewChatCommand> => new Map(
  [...changes.values()].flatMap((change) => [change, ...change.attached]).flatMap(({ command }) => (
    command?.aliases.map((alias): [string, NewChatCommand] => [alias, command]) ?? []
  )),
);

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

  /**
   * Answers a message; the failures of the AI server are part of the answer (`error`). `presets` are the
   * ready-made commands that may be what it asks for: when one is, it is used as it is. `readyMade` are the
   * events and alerts the model may use instead of writing its own.
   */
  async send(channel: AiHelperTarget, rawText: string, presets: AiHelperPreset[] = [], readyMade: AiHelperReadyMade[] = []): Promise<AiHelperMessage[]> {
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
        const ready: AiHelperPreset[] = [];
        const parts = new Set(presets.map(({ part }) => part));
        for (const part of parts) {
          const used = await this.usePreset(channel, conversation, answer, part, presets.filter((preset) => preset.part === part));
          if (used) ready.push(used);
        }
        const isDone = ready.length > 0 && ready.length === parts.size && ready.every(({ whole }) => whole);
        if (!isDone) await this.answer(channel, conversation, answer, presets, ready, readyMade);
        if (ready.length) answer.text = [...ready.map(({ note }) => note), answer.text].filter(Boolean).join('\n\n');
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
        if (change.preset) conversation.declined.add(change.preset);
        this.remember(conversation, `The person cancelled: ${change.change} ${describeItem(change.item)}`);
      }
      conversation.changes.delete(confirmationId);
      confirmation.status = accept ? 'accepted' : 'cancelled';
      if (accept) await this.applyAttached(channel.id, conversation, message, change);
      return conversation.messages;
    });
  }

  /** Uses the ready-made command a part of the message asks for, when one is. Undefined when none is, and the model has to do it. */
  private async usePreset(
    channel: AiHelperTarget, conversation: Conversation, answer: AiHelperMessage, part: string, presets: AiHelperPreset[],
  ): Promise<AiHelperPreset | undefined> {
    const exact = presets.find((preset) => preset.exact);
    const offered = presets.filter(({ id }) => !conversation.declined.has(id)).map((preset) => ({
      preset, id: preset.id, aliases: preset.command.aliases, description: preset.command.description ?? '', score: preset.score,
    }));
    if (!exact && !offered.length) return undefined;
    const ask = async (system: string, user: string) => (
      await askPatiently(() => requestAiToolCompletion(channel, conversation.models, [
        { role: 'system', content: system }, { role: 'user', content: user },
      ], [], this.aiOptions()))
    ).content;
    const chosen = exact ? { choice: { preset: exact }, sure: true } : await choosePreset(ask, part, offered);
    if (!chosen) return undefined;
    const { choice: { preset }, sure } = chosen;
    if (preset.saved) return sure ? preset : undefined;
    return await this.takePreset(channel, conversation, answer, preset, sure) ? preset : undefined;
  }

  /** Saves a ready-made command, or leaves it for the person when it is not sure or replaces another. False when it cannot be used. */
  private async takePreset(channel: AiHelperTarget, conversation: Conversation, answer: AiHelperMessage, preset: AiHelperPreset, sure: boolean): Promise<boolean> {
    try {
      const { main, subcommands } = presetChanges(channel.services.commands, channel.id, preset);
      if (sure && main.change === 'create') {
        for (const change of [main, ...subcommands]) await this.record(channel.id, conversation, answer, await change.apply());
      } else {
        this.ask(conversation, answer, main, subcommands);
      }
      return true;
    } catch (error) {
      if (!isExplainedError(error)) throw error;
      logger.warn(`The AI helper could not use the ready-made command ${preset.id}: ${error.message}`);
      return false;
    }
  }

  private aiOptions(): AiOptions {
    return { ...this.options.ai, timeoutMs: Math.max(this.options.ai.timeoutMs, MIN_TIMEOUT_MS) };
  }

  /** `ready` are the ready-made commands, of those offered (`presets`), that already do a part of what was asked. */
  private async answer(
    channel: AiHelperTarget, conversation: Conversation, answer: AiHelperMessage, presets: AiHelperPreset[], ready: AiHelperPreset[], readyMade: AiHelperReadyMade[],
  ): Promise<void> {
    const system = getAiHelperPrompt(channel.broadcaster);
    const messages: AiToolMessage[] = [
      { role: 'system', content: system },
      ...conversation.messages.filter(({ text }) => text).map(({ role, text }) => ({ role, content: text })),
    ];
    const asked = messages[messages.length - 1];
    // Here and not in the system prompt, which stays the same so the provider can keep it.
    const done = conversation.done.length ? `(Done before in this conversation:\n${conversation.done.join('\n')})\n` : '';
    const readyNote = ready.length ? `(Already ${answer.confirmations.length ? 'done, or waiting for the person to accept it in the panel' : 'saved'}, complete and right:
${ready.map(({ command }) => `- command !${command.aliases[0]}: ${command.description ?? ''}`).join('\n')}
Do not write them again: do only the rest of what is asked, each thing in its own command. An alert of one of them shows {RESPONSE}, what the bot says.)\n` : '';
    const language = languageOf(conversation.messages.filter(({ role }) => role === 'user').map(({ text }) => text));
    const topics = topicsOf(conversation.messages[conversation.messages.length - 1].text, readyMade);
    if (topics.includes('giveaways')) answer.page = 'giveaways';
    const reference = topics.map((topic) => `(${AI_HELPER_REFERENCE[topic]})\n`).join('');
    asked.content = `${done}${readyNote}${describeReadyMade(readyMade)}${reference}${reminder(language)}\n\n${asked.content}`;
    // What was asked to be saved and is still wrong: the model may say it is done.
    const failed = new Set<string>();
    // What a ready-made command writes stays; who uses it, or how often, may be part of what was asked.
    const created = new Set<string>(answer.results.map(itemKey));
    const mistakes = new Map<string, number>();
    const wrong: Array<{ call: AiToolCall; answer: AiToolMessage }> = [];
    // Alerts that came before their command.
    const early = new Set<string>();
    let stuck = false;
    // A ready-made command turned out to be all that was asked: the model would go on with a copy of it.
    let isDone = false;
    let reminders = 0;
    let known = new Set<AiHelperTopic>(topics);
    let saved = new Set<string>();
    const ai = this.aiOptions();
    const readyKept = new Set<string>();
    const refused = new Set<string>();
    let sentArguments = '';
    // Only with the last thing saved: once is enough.
    let noted: { message: AiToolMessage; content: string } | undefined;
    const { text } = conversation.messages[conversation.messages.length - 1];
    const said = conversation.messages.filter(({ role }) => role === 'user').map(({ text }) => text).join('\n');
    const run = (name: string, args: string) => runAiHelperTool({ ...channel, said, created, known, readyMade, readyKept, saysOwn: SAYS_OWN.test(text), wantsMotion: WANTS_MOTION.test(text), saysEveryone: SAYS_EVERYONE.test(text), refused, pending: pendingCommands(conversation) }, name, args);
    const keep = async (name: string, outcome: AiHelperToolOutcome) => {
      if (outcome.page) answer.page = outcome.page;
      if (outcome.result || outcome.change || outcome.asks || outcome.stays) failed.delete(name);
      else if (name.startsWith('save_')) failed.add(name);
      for (const result of outcome.also ?? []) {
        created.add(itemKey(result));
        await this.record(channel.id, conversation, answer, result);
      }
      if (outcome.result) {
        if (outcome.result.action === 'created') created.add(itemKey(outcome.result));
        await this.record(channel.id, conversation, answer, outcome.result);
      }
      if (outcome.change) this.ask(conversation, answer, outcome.change);
      const item = outcome.result ?? outcome.change?.item;
      if (outcome.ready && item && !SAYS_OWN.test(text)) readyKept.add(itemKey(item));
    };
    for (let step = 0; step < MAX_STEPS && !stuck; step += 1) {
      const ask = () => askPatiently(() => requestAiToolCompletion(channel, conversation.models, messages, AI_HELPER_TOOLS, ai));
      const { content, toolCalls } = await ask().catch((error: unknown) => {
        // It does not fit: what was said before goes, and what was done stays with the message.
        if (errorCodeOf(error) !== 'context' || !messages.splice(1, messages.indexOf(asked) - 1).length) throw error;
        return ask();
      });
      const saves = [...answer.results, ...answer.confirmations, ...answer.confirmations.flatMap(({ also = [] }) => also)];
      if (!toolCalls.length && early.size) {
        // Some models give the alert another name than its command: with a single new one, there is no doubt.
        const commands = saves.filter(({ kind, name }) => kind === 'command' && !saves.some((other) => other.kind === 'alert' && other.name === name));
        for (const alert of commands.length === 1 ? early : []) {
          await keep('save_alert', await run('save_alert', JSON.stringify({ ...JSON.parse(alert) as object, name: commands[0].name })));
          early.delete(alert);
        }
      }
      // Small models stop halfway and say that it is all done.
      const missing = new Set([...failed].map((name) => name.replace('save_', '')));
      // What the person gave is lost when the model writes a variable where it went.
      if (saves.length) for (const link of linksOf(text)) if (!hasLink(sentArguments, link)) missing.add(`${link}, which goes written as it is`);
      // An answer or a question stays as it is; an announcement does not.
      if (saves.length || !`${text}${content}`.includes('?')) {
        const pending = pendingCommands(conversation);
        for (const [, alias] of text.matchAll(NAMED_COMMAND)) {
          if (!pending.has(alias.toLowerCase()) && !channel.services.commands.getCommand(channel.id, alias.toLowerCase())) missing.add(`command !${alias}`);
        }
        if (ASKS_FOR_ALERT.test(text) && !topics.includes('giveaways') && !answer.results.some(({ kind }) => kind === 'alert') && !answer.confirmations.some(({ kind, also = [] }) => kind === 'alert' || also.some((item) => item.kind === 'alert'))) missing.add('alert');
      }
      if (!toolCalls.length && missing.size && reminders < MAX_REMINDERS) {
        // It says it is done, or gives up, and something was not saved.
        reminders += 1;
        messages.push({ role: 'assistant', content: content || '...' }, {
          role: 'user', content: `Not saved yet: ${[...missing].join(', ')}. Call the tool again, corrected. If it cannot be done, tell me what is missing, in my language.`,
        });
        continue;
      }
      // Songs and giveaways are already made: there may be nothing to do.
      if (!toolCalls.length && !step && !content.includes('?') && !topics.includes('music') && !topics.includes('giveaways')) {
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
        else if (missing.size) answer.error = 'not-saved';
        return;
      }
      answer.text = '';
      messages.push({ role: 'assistant', content: content || null, tool_calls: toolCalls });
      // One at a time and in order: a timer may call the command saved just before it.
      const read = new Set(known);
      // Something only the person knows is missing: what came with it was written without that too.
      let asks = false;
      for (const call of toolCalls) {
        if (asks && call.function.name.startsWith('save_')) {
          messages.push({ role: 'tool', tool_call_id: call.id, content: 'NOT SAVED: first ask the person for what is missing. If this one does not need it, send it again.' });
          continue;
        }
        // A small model may send the same until the steps run out.
        const sent = `${call.function.name} ${call.function.arguments}`;
        sentArguments += call.function.arguments;
        if (saved.has(sent)) {
          messages.push({ role: 'tool', tool_call_id: call.id, content: 'It is already saved exactly like this. If nothing else is missing, answer the person.' });
          continue;
        }
        let { arguments: args } = call.function;
        if (call.function.name === 'save_command') {
          const twin = findTwin(presets.filter(({ id }) => !conversation.declined.has(id)), ready, args, text);
          if (twin && await this.takePreset(channel, conversation, answer, twin, false)) {
            ready.push(twin);
            isDone = twin.part === text;
          }
          const own = ready.find((preset) => writesPreset(preset, args));
          // Not when it waits to replace another: what is saved under that name is still the other.
          const isThere = own && (own.saved || answer.results.some(({ kind, name }) => kind === 'command' && own.command.aliases.includes(name))
            || pendingCommands(conversation).has(own.command.aliases[0]));
          const change = isThere ? changeOfPreset(own, args, text) : undefined;
          if (own && !change) {
            messages.push({ role: 'tool', tool_call_id: call.id, content: `NOT SAVED: !${own.command.aliases[0]} is a ready-made command that is already ${answer.confirmations.length ? 'saved or waiting for the person to accept it in the panel' : 'saved'}, and what it writes stays. Another command needs aliases of its own. If nothing else is missing, answer the person.` });
            continue;
          }
          args = change ?? args;
        }
        const outcome = await run(call.function.name, args);
        outcome.read?.forEach((topic) => read.add(topic));
        asks ||= !!outcome.asks;
        const answered: AiToolMessage = { role: 'tool', tool_call_id: call.id, content: outcome.answer };
        messages.push(answered);
        if (outcome.answer.startsWith('ERROR')) {
          const times = (mistakes.get(sent) ?? 0) + 1;
          mistakes.set(sent, times);
          const errors = (mistakes.get(outcome.answer) ?? 0) + 1;
          mistakes.set(outcome.answer, errors);
          stuck = times >= MAX_SAME_MISTAKE || errors >= MAX_SAME_ERROR;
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
        await keep(call.function.name, outcome);
        // Another version of something may go back to an earlier one.
        if (outcome.result || outcome.change) {
          saved = new Set([...saved].filter((earlier) => !earlier.startsWith(`${call.function.name} `)));
          if (!outcome.corrected) saved.add(sent);
        }
        if (outcome.early) early.add(call.function.arguments);
        if (call.function.name !== 'save_command' || (!outcome.result && !outcome.change)) continue;
        for (const alert of early) {
          const late = await run('save_alert', alert);
          if (late.early) continue;
          early.delete(alert);
          answered.content += `\n${late.answer}`;
          await keep('save_alert', late);
        }
      }
      if (isDone) return;
      const last = messages[messages.length - 1];
      if (last.content && /^(?:Saved|WAITING):/.test(last.content)) {
        if (noted) noted.message.content = noted.content;
        noted = { message: last, content: last.content };
        last.content += answerNote(language);
      }
      known = read;
    }
    if (stuck) {
      answer.error = 'not-saved';
      return;
    }
    logger.warn(`The AI helper stopped after ${MAX_STEPS} requests (aiModel ${getAiSettings(channel).aiModel || 'default'})`);
    // What was asked may be done, and it went on correcting it.
    if (failed.size || (!answer.results.length && !answer.confirmations.length)) answer.error = 'incomplete';
  }

  private async record(channelId: number, conversation: Conversation, message: AiHelperMessage, result: AiHelperResult): Promise<void> {
    // Corrected in the same answer: for the person it is still the one thing that was created.
    if (!message.results.some((earlier) => itemKey(earlier) === itemKey(result) && earlier.action !== 'removed' && result.action === 'updated')) {
      message.results.push(result);
      this.remember(conversation, `${result.action} ${describeItem(result)}`);
    }
    await this.options.onChanged(channelId, result.kind);
  }

  /** Saves what uses a command that was waiting, now that it is there. */
  private async applyAttached(channelId: number, conversation: Conversation, message: AiHelperMessage, { attached }: PendingChange): Promise<void> {
    for (const change of attached) {
      try {
        await this.record(channelId, conversation, message, await change.apply());
      } catch (error) {
        // It was right when it was asked for: the channel changed since. What was saved stays.
        if (!isExplainedError(error)) throw error;
        logger.warn(`The AI helper could not save the ${describeItem(change.item)}: ${error.message}`);
        message.error = 'not-saved';
      }
    }
  }

  /** Leaves a change for the person: with the command it uses, when that one waits too, or on its own. */
  private ask(conversation: Conversation, message: AiHelperMessage, change: AiHelperChange, uses: AiHelperChange[] = []): void {
    const { needs = [] } = change;
    const hosts = message.confirmations.flatMap((confirmation) => {
      const waiting = conversation.changes.get(confirmation.id);
      const commands = waiting ? [waiting, ...waiting.attached].flatMap(({ command }) => command?.aliases ?? []) : [];
      // A new version of the one that waits takes its place, below.
      return waiting && itemKey(waiting.item) !== itemKey(change.item) && commands.some((alias) => needs.includes(alias)) ? [{ confirmation, waiting }] : [];
    });
    if (hosts.length === 1 && change.change === 'create') {
      const [{ confirmation, waiting }] = hosts;
      waiting.attached = [...waiting.attached.filter(({ item }) => itemKey(item) !== itemKey(change.item)), change];
      confirmation.also = waiting.attached.map(({ item }) => item);
      return;
    }
    const confirmation: AiHelperConfirmation = {
      ...change.item, id: randomUUID(), change: change.change, ...(change.detail ? { detail: change.detail } : {}), ...(change.preset ? { readyMade: true } : {}), status: 'pending',
    };
    // The model may correct a change it just asked for: only the last one counts.
    const repeated = message.confirmations.findIndex(({ kind, name, source }) => (
      kind === confirmation.kind && name === confirmation.name && source === confirmation.source
    ));
    let attached = uses;
    let { preset } = change;
    if (repeated >= 0) {
      const [earlier] = message.confirmations.splice(repeated, 1);
      // What uses the command still uses the corrected one.
      const waited = conversation.changes.get(earlier.id);
      if (change.command) attached = waited?.attached ?? [];
      // Only who uses it or its cooldown changed: it is still the ready-made one.
      if (waited?.preset) {
        preset = waited.preset;
        confirmation.readyMade = true;
        delete confirmation.detail;
      }
      conversation.changes.delete(earlier.id);
    }
    if (attached.length) confirmation.also = attached.map(({ item }) => item);
    message.confirmations.push(confirmation);
    conversation.changes.set(confirmation.id, { ...change, ...(preset ? { preset } : {}), attached });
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
      messages: [], changes: new Map(), done: [], declined: new Set(), models: createAiModelCache(), lastUsedAt: Date.now(), busy: false,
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
