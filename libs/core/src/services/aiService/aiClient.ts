import { AI_API_KEY_VARIABLE } from '../../configuration/chatCommandVariables';
import { ChannelContext } from '../../domain/channel';
import { isHttpRequestError } from '../../domain/http';
import logger from '../../utils/logger';

import {
  AiOptions,
  STRICT_RESPONSE_FORMAT,
  getAiSettings,
} from './aiConfig';
import { ChatMessage } from './types';

type ChatCompletionResponse = {
  choices?: Array<{ message?: { content?: string } }>;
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

export const estimatePromptTokens = (
  messages: ChatMessage[],
  responseFormat: object = STRICT_RESPONSE_FORMAT,
): number => {
  const requestCharacters = JSON.stringify({ messages, response_format: responseFormat }).length;
  return Math.ceil(requestCharacters / 3);
};

const getBaseUrl = (url: string): string => url.replace(/\/$/, '');

/** The channel's API key as a Bearer token, for servers that ask for one (OpenAI); none without a key. */
const getAiHeaders = async (channel: ChannelContext): Promise<Record<string, string>> => {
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

const fetchModels = async (channel: ChannelContext, cache: AiModelCache, options: AiOptions): Promise<void> => {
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
const refreshModels = async (channel: ChannelContext, cache: AiModelCache, options: AiOptions): Promise<void> => {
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

const logTokenUsage = (messages: ChatMessage[], response: ChatCompletionResponse): void => {

  const promptCharacters = messages.reduce((total, message) => total + message.content.length, 0);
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

/**
 * Asks the channel's AI server (its aiUrl, through channel.http). Rejects with AiContextLimitError
 * before the request when it would not fit, AiHttpError on an error status, or HttpRequestError.
 */
export const requestAiCompletion = async (
  channel: ChannelContext,
  cache: AiModelCache,
  messages: ChatMessage[],
  options: AiOptions,
): Promise<string | undefined> => {
  const estimatedPromptTokens = estimatePromptTokens(messages, STRICT_RESPONSE_FORMAT);
  await refreshModels(channel, cache, options);
  const { maxContextTokens } = cache;
  const estimatedRequestTokens = estimatedPromptTokens + AI_RESPONSE_TOKEN_RESERVE;

  if (maxContextTokens && estimatedRequestTokens > maxContextTokens) {
    logger.warn(
      `AI request rejected before provider call: estimated=${estimatedRequestTokens}, max=${maxContextTokens}`,
    );
    throw new AiContextLimitError(estimatedRequestTokens, maxContextTokens);
  }

  const { aiUrl, aiModel } = getAiSettings(channel);
  const headers = await getAiHeaders(channel);
  const post = (responseFormat: object) => channel.http.request({
    method: 'POST',
    url: `${getBaseUrl(aiUrl)}/chat/completions`,
    headers,
    body: {
      model: cache.selectedModelKey || aiModel,
      response_format: responseFormat,
      messages,
    },
    timeoutMs: options.timeoutMs,
    maxBytes: AI_MAX_BYTES,
  });

  let response = await post(STRICT_RESPONSE_FORMAT);
  if (response.status === 400 || response.status === 422) {
    logger.warn('AI JSON Schema unavailable; retrying with text format');
    response = await post({ type: 'text' });
  }
  if (!isSuccess(response.status)) throw new AiHttpError(response.status, response.data);

  return getCompletionContent(messages, (response.data || {}) as ChatCompletionResponse, options);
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
