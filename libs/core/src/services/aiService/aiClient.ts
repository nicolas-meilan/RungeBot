import { AI_API_KEY_VARIABLE } from '../../configuration/chatCommandVariables';
import type { ChannelContext } from '../../domain/channel';
import { isHttpRequestError } from '../../domain/http';
import logger from '../../utils/logger';

import {
  AiOptions,
  STRICT_RESPONSE_FORMAT,
  getAiSettings,
} from './aiConfig';
import { ChatMessage } from './types';

/** What the AI requests need of a channel: the panel's helper works without a running one. */
export type AiChannel = Pick<ChannelContext, 'id' | 'repos' | 'http'>;

/** A tool the model asks to run; `arguments` is JSON text, as the model wrote it. */
export interface AiToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

/** A message of a conversation with tools, as the Chat Completions API defines it. */
export type AiToolMessage =
  | ChatMessage
  | { role: 'assistant'; content: string | null; tool_calls: AiToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

type ChatCompletionResponse = {
  choices?: Array<{ message?: { content?: string | null; tool_calls?: AiToolCall[] } }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
  };
};

type AiModel = {
  display_name?: string;
  key?: string;
  loaded_instances?: Array<{
    id?: string;
    config?: {
      context_length?: number;
    };
  }>;
};

type AiModelsResponse = {
  models?: AiModel[];
  data?: Array<{ id?: string }>;
};

/** Largest AI request or response body, in bytes. */
const AI_MAX_BYTES = 1024 * 1024;
const AI_RESPONSE_TOKEN_RESERVE = 256;
const MODEL_METADATA_REFRESH_MS = 15 * 60 * 1000;

export class AiContextLimitError extends Error {
  constructor(
    public readonly estimatedTokens: number,
    public readonly maxTokens: number,
  ) {
    super(`The AI request needs about ${estimatedTokens} tokens and the model accepts ${maxTokens}`);
    this.name = 'AiContextLimitError';
  }
}

/** The AI server answered with an error status. */
export class AiHttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly data: unknown,
  ) {
    super(`AI server answered HTTP ${status}`);
    this.name = 'AiHttpError';
  }
}

/** What answers at the URL is not a Chat Completions API: some servers (LM Studio) say 200 to any path. */
export class AiUnexpectedAnswerError extends Error {
  constructor() {
    super('The answer is not a chat completion: check that aiUrl is the right URL');
    this.name = 'AiUnexpectedAnswerError';
  }
}

/**
 * What the AI server said about its models: the model to ask and its context limit. It belongs to
 * one endpoint (URL and configured model); when the channel changes either, it starts over.
 */
export interface AiModelCache {
  endpoint?: string;
  selectedModelKey?: string;
  maxContextTokens?: number;
  fetchedAt: number;
  pending?: Promise<void>;
}

export const createAiModelCache = (): AiModelCache => ({ fetchedAt: 0 });

const estimateTokens = (request: object): number => Math.ceil(JSON.stringify(request).length / 3);

export const estimatePromptTokens = (
  messages: ChatMessage[],
  responseFormat: object = STRICT_RESPONSE_FORMAT,
): number => estimateTokens({ messages, response_format: responseFormat });

const getBaseUrl = (url: string): string => url.replace(/\/$/, '');

/** The channel's API key as a Bearer token, for servers that ask for one (OpenAI); none without a key. */
const getAiHeaders = async (channel: AiChannel): Promise<Record<string, string>> => {
  const key = await channel.repos.userVariables.getUserVariableValue(channel.id, AI_API_KEY_VARIABLE);
  return key ? { Authorization: `Bearer ${key}` } : {};
};

const isSuccess = (status: number): boolean => status >= 200 && status < 300;

const getValidContextLength = (model?: AiModel): number | undefined => {
  const contextLength = model?.loaded_instances?.[0]?.config?.context_length;

  return Number.isFinite(contextLength) && contextLength! > 0
    ? contextLength
    : undefined;
};

const normalizeModelName = (value: string): string => value
  .toLowerCase()
  .replace(/\s+/g, '');

const fetchModels = async (channel: AiChannel, cache: AiModelCache, options: AiOptions): Promise<void> => {
  const { aiUrl, aiModel } = getAiSettings(channel);
  try {
    const response = await channel.http.request({
      method: 'GET',
      url: `${getBaseUrl(aiUrl)}/models`,
      headers: await getAiHeaders(channel),
      timeoutMs: options.timeoutMs,
      maxBytes: AI_MAX_BYTES,
    });
    if (!isSuccess(response.status)) throw new AiHttpError(response.status, response.data);

    const modelResponse = response.data as AiModelsResponse | undefined;
    const models = modelResponse?.models || modelResponse?.data?.map((model) => ({ key: model.id, display_name: model.id })) || [];
    const matchedModel = models.find((model) => (
      !!model.display_name && normalizeModelName(model.display_name) === normalizeModelName(aiModel)
    ));
    const model = matchedModel || models[0];
    cache.selectedModelKey = model?.key || model?.display_name;
    cache.maxContextTokens = getValidContextLength(model);

    logger.info(
      `AI model selected: ${cache.selectedModelKey || 'none'} (${matchedModel ? 'aiModel display_name match' : 'first model fallback'})`,
    );

    if (cache.maxContextTokens) {
      logger.info(`AI model context limit discovered: ${cache.maxContextTokens}`);
    }
  } catch {
    logger.warn('AI model context limit could not be discovered from /models');
    cache.maxContextTokens = undefined;
  }
};

/** Asks the server for its models at most every 15 minutes per endpoint; one request at a time. */
const refreshModels = async (channel: AiChannel, cache: AiModelCache, options: AiOptions): Promise<void> => {
  const { aiUrl, aiModel } = getAiSettings(channel);
  const endpoint = `${aiUrl}\n${aiModel}`;
  if (cache.endpoint !== endpoint) {
    cache.endpoint = endpoint;
    cache.selectedModelKey = undefined;
    cache.maxContextTokens = undefined;
    cache.fetchedAt = 0;
    cache.pending = undefined;
  }
  if (Date.now() - cache.fetchedAt < MODEL_METADATA_REFRESH_MS) return;

  if (!cache.pending) {
    const pending: Promise<void> = fetchModels(channel, cache, options).finally(() => {
      if (cache.pending !== pending) return;
      cache.fetchedAt = Date.now();
      cache.pending = undefined;
    });
    cache.pending = pending;
  }
  await cache.pending;
};

const logTokenUsage = (messages: AiToolMessage[], response: ChatCompletionResponse): void => {

  const promptCharacters = messages.reduce((total, message) => total + (message.content?.length ?? 0), 0);
  const completionCharacters = response.choices?.[0]?.message?.content?.length || 0;
  const estimatedPromptTokens = Math.ceil(promptCharacters / 4);
  const estimatedCompletionTokens = Math.ceil(completionCharacters / 4);
  const usage = response.usage;

  logger.info(
    `AI token usage: prompt=${usage?.prompt_tokens ?? estimatedPromptTokens} (${usage?.prompt_tokens === undefined ? 'estimated' : 'provider'}), completion=${usage?.completion_tokens ?? estimatedCompletionTokens} (${usage?.completion_tokens === undefined ? 'estimated' : 'provider'}), total=${usage?.total_tokens ?? estimatedPromptTokens + estimatedCompletionTokens}, messages=${messages.length}`,
  );
};

const getCompletionContent = (
  messages: ChatMessage[],
  response: ChatCompletionResponse,
  options: AiOptions,
): string | undefined => {
  if (options.logTokenUsage) logTokenUsage(messages, response);
  return response.choices?.[0]?.message?.content?.trim();
};

/** Finds out the model and its context, and rejects a request that would not fit. */
const prepareRequest = async (channel: AiChannel, cache: AiModelCache, estimatedPromptTokens: number, options: AiOptions): Promise<void> => {
  await refreshModels(channel, cache, options);
  const { maxContextTokens } = cache;
  const estimatedRequestTokens = estimatedPromptTokens + AI_RESPONSE_TOKEN_RESERVE;

  if (maxContextTokens && estimatedRequestTokens > maxContextTokens) {
    logger.warn(
      `AI request rejected before provider call: estimated=${estimatedRequestTokens}, max=${maxContextTokens}`,
    );
    throw new AiContextLimitError(estimatedRequestTokens, maxContextTokens);
  }
};

const postCompletion = async (channel: AiChannel, cache: AiModelCache, body: object, options: AiOptions) => {
  const { aiUrl, aiModel } = getAiSettings(channel);
  return channel.http.request({
    method: 'POST',
    url: `${getBaseUrl(aiUrl)}/chat/completions`,
    headers: await getAiHeaders(channel),
    body: { model: cache.selectedModelKey || aiModel, ...body },
    timeoutMs: options.timeoutMs,
    maxBytes: AI_MAX_BYTES,
  });
};

/**
 * Asks the channel's AI server (its aiUrl, through channel.http). Rejects with AiContextLimitError
 * before the request when it would not fit, AiHttpError on an error status, or HttpRequestError.
 */
export const requestAiCompletion = async (
  channel: AiChannel,
  cache: AiModelCache,
  messages: ChatMessage[],
  options: AiOptions,
): Promise<string | undefined> => {
  await prepareRequest(channel, cache, estimatePromptTokens(messages), options);
  const post = (responseFormat: object) => postCompletion(channel, cache, { response_format: responseFormat, messages }, options);

  let response = await post(STRICT_RESPONSE_FORMAT);
  if (response.status === 400 || response.status === 422) {
    logger.warn('AI JSON Schema unavailable; retrying with text format');
    response = await post({ type: 'text' });
  }
  if (!isSuccess(response.status)) throw new AiHttpError(response.status, response.data);

  return getCompletionContent(messages, (response.data || {}) as ChatCompletionResponse, options);
};

/**
 * Asks the AI server for the next step of a conversation with tools: a text, the tools to run, or both.
 * Rejects like requestAiCompletion. A 400 is tried once more: servers answer it when the model wrote a
 * call they could not read.
 */
export const requestAiToolCompletion = async (
  channel: AiChannel,
  cache: AiModelCache,
  messages: AiToolMessage[],
  tools: readonly object[],
  options: AiOptions,
): Promise<{ content: string; toolCalls: AiToolCall[] }> => {
  await prepareRequest(channel, cache, estimateTokens({ messages, tools }), options);
  // Servers reject an empty list.
  const post = () => postCompletion(channel, cache, { messages, ...(tools.length ? { tools } : {}) }, options);
  let response = await post();
  if (response.status === 400) response = await post();
  if (!isSuccess(response.status)) throw new AiHttpError(response.status, response.data);

  const data = (response.data || {}) as ChatCompletionResponse;
  if (!Array.isArray(data.choices)) throw new AiUnexpectedAnswerError();
  if (options.logTokenUsage) logTokenUsage(messages, data);
  const message = data.choices?.[0]?.message;
  return { content: message?.content?.trim() ?? '', toolCalls: message?.tool_calls ?? [] };
};

const logHttpError = (status: number, data: unknown): void => {
  const responseData = typeof data === 'string' ? data : JSON.stringify(data);
  logger.error(`AI error: HTTP ${status}${responseData ? ` - ${responseData}` : ''}`);
};

export const logAiRequestError = (error: unknown, options: Pick<AiOptions, 'timeoutMs'>): void => {
  if (error instanceof AiHttpError) {
    logHttpError(error.status, error.data);
    return;
  }

  if (error instanceof AiUnexpectedAnswerError) {
    logger.error(`AI error: ${error.message}`);
    return;
  }

  if (!isHttpRequestError(error)) {
    logger.error('AI error: unknown failure');
    return;
  }

  if (error.timedOut) {
    logger.error(`AI error: timeout after ${options.timeoutMs}ms`);
    return;
  }

  if (error.response) {
    logHttpError(error.response.status, error.response.data);
    return;
  }

  logger.error('AI error: connection failed');
};
