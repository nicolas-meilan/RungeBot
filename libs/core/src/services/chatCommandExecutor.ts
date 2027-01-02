import type { DiscordConfig, DiscordPost } from '../domain/discord';
import { protectMentions } from './discordMentions';
import { MAX_COMMAND_COOLDOWN_SECONDS } from './commandCooldowns';
import { CHAT_NAME_SOURCE } from '../domain/names';
import { randomInt } from 'crypto';
import { HttpClient, HttpResponse, isHttpRequestError } from '../domain/http';
import { normalizeTwitchUsername } from '../utils/twitchUsername';
import {
  assertDeclaredVariablesAreBraced,
  findChatCommandVariableReferences,
  getChatCommandVariableDefinition,
  resolveChatCommandVariables,
} from './chatCommandVariables';
import { RUNTIME_VARIABLES } from '../configuration/chatCommandVariables';
import type { TemplateCounters } from './commandCounters';
import { ChannelContext, DelayedResponse } from '../domain/channel';
import { ADMIN_COMMANDS, LIST_FUNCTION_NAMES, ListCommand } from '../configuration/builtinCommands';

/** The argument separator of a command that stores none. */
export const COMMAND_DELIMITER = '/';

export const CHAT_COMMAND_REQUEST_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type ChatCommandRequestMethod = typeof CHAT_COMMAND_REQUEST_METHODS[number];
/** HTTP request a command runs before rendering its response. */
export type ChatCommandRequest = {
  method: ChatCommandRequestMethod;
  url: string;
  headers: Record<string, string>;
  body?: Record<string, unknown>;
  error: string;
};
/** Every stored command has this shape; only the optional request differs between commands. */
export type ChatCommandDefinition = {
  response: string;
  argumentSeparator?: string;
  optionalArguments?: string[];
  request?: ChatCommandRequest;
  /** Seconds after a run from the chat during which the command does not run again (mods and the broadcaster skip it). */
  cooldownSeconds?: number;
  /** Posts in Discord too. With a message of its own, the response may be empty. */
  discord?: DiscordConfig;
};
export type ChatCommandArguments = Record<string, string | string[]>;
export type ChatCommandRequestResult = {
  response?: unknown;
  error?: unknown;
};
export type ChatCommandRequestObserver = (result: ChatCommandRequestResult) => void;
export type ChatCommandReferenceResolver = (
  alias: string,
  argumentsByName: ChatCommandArguments,
  forwardAllArguments?: boolean,
) => Promise<string>;
export type TemplateCommandResolver = (
  alias: string,
  rawArguments: string,
  renderValue: (template: string) => Promise<string>,
  options?: {
    withEvent?: boolean;
    /** A list function's arguments, already separated and rendered: the alias is its list command. */
    listArguments?: string[];
  },
) => Promise<unknown>;
/** Arguments that a person typed wrong, or did not type: its message is for the chat. */
export class ChatCommandArgumentError extends Error {}
export type CommandSideOutput = { silent: string[]; delayed: DelayedResponse[]; discord: DiscordPost[] };
export const createCommandSideOutput = (): CommandSideOutput => ({ silent: [], delayed: [], discord: [] });

/** The parts of a text between slashes. With `spaced`, only a slash with a space (or an end) on each side separates. */
export const splitTopLevelCommandSections = (value: string, { spaced = false } = {}): string[] => {
  const sections: string[] = [];
  let sectionStart = 0;
  let quote = '';
  let depth = 0;
  let escaped = false;

  for (let index = 0; index < value.length; index += 1) {
    const character = value[index];
    if (quote) {
      if (escaped) {
        escaped = false;
      } else if (character === '\\') {
        escaped = true;
      } else if (character === quote) {
        quote = '';
      }
      continue;
    }

    if (character === '"' || character === '\'') {
      let previousIndex = index - 1;
      while (previousIndex >= sectionStart && /\s/.test(value[previousIndex])) previousIndex -= 1;
      const previousCharacter = value[previousIndex];
      if (
        previousIndex < sectionStart
        || previousCharacter === COMMAND_DELIMITER
        || previousCharacter === '='
        || previousCharacter === '('
      ) {
        quote = character;
      }
    } else if (character === '(') {
      depth += 1;
    } else if (character === ')') {
      depth -= 1;
      if (depth < 0) throw new Error('Command contains an unexpected closing parenthesis.');
    } else if (
      character === COMMAND_DELIMITER && depth === 0
      && (!spaced || (/^\s?$/.test(value[index - 1] ?? '') && /^\s?$/.test(value[index + 1] ?? '')))
    ) {
      sections.push(value.slice(sectionStart, index).trim());
      sectionStart = index + 1;
    }
  }
  if (quote || depth !== 0) throw new Error('Command contains an unclosed quote or parenthesis.');
  sections.push(value.slice(sectionStart).trim());
  return sections;
};

const MAX_ENDPOINT_RESPONSE_BYTES = 64 * 1024;
const MAX_ENDPOINT_TIMEOUT_MS = 10_000;
const MAX_ARGUMENT_LENGTH = 500;
const MAX_CHAT_RESPONSE_LENGTH = 400;
const MAX_TEMPLATE_LENGTH = 4_000;
/** Each function inside another takes two or three: enough for an if that updates a list with a sum. */
const MAX_TEMPLATE_DEPTH = 24;
const MAX_TEMPLATE_OPERATIONS = 200;
const MIN_DELAY_SECONDS = 1;
const MAX_DELAY_SECONDS = 300;
const MAX_DELAYED_RESPONSES = 3;
const DELAY_PATTERN = /^\s*(\d+)\s*\/([\s\S]*)$/;
const DEFAULT_REQUEST_ERROR = 'The request failed.';
const RESERVED_TEMPLATE_VARIABLES = new Set<string>(Object.values(RUNTIME_VARIABLES));
const DISALLOWED_HEADER_NAMES = new Set([
  'connection',
  'content-length',
  'host',
  'proxy-authorization',
  'transfer-encoding',
]);

const sanitizeText = (value: string): string => value
  .split('')
  .filter((character) => {
    const code = character.charCodeAt(0);
    return code > 0x1f && (code < 0x7f || code > 0x9f);
  })
  .join('')
  .replace(/\s+/g, ' ')
  .trim();

const trimStringValues = (value: unknown): unknown => {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return value.map(trimStringValues);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [key, trimStringValues(child)]),
    );
  }
  return value;
};

const readAttributeValue = (source: string, start: number): { value: string; next: number } => {
  const quote = source[start];
  if (quote === '"' || quote === '\'') {
    let value = '';
    let index = start + 1;
    while (index < source.length) {
      const character = source[index];
      if (character === '\\' && index + 1 < source.length) {
        const next = source[index + 1];
        value += next === quote || next === '\\' ? next : `\\${next}`;
        index += 2;
        continue;
      }
      if (character === quote) return { value, next: index + 1 };
      value += character;
      index += 1;
    }
    throw new Error('Endpoint directive contains an unterminated quoted value.');
  }

  if (source[start] === '{' || source[start] === '[' || source[start] === '(') {
    const closingDelimiter: Record<string, string> = { '{': '}', '[': ']', '(': ')' };
    const stack = [closingDelimiter[source[start]]];
    let index = start + 1;
    let nestedQuote = '';
    let escaped = false;
    while (index < source.length) {
      const character = source[index];
      if (nestedQuote) {
        if (escaped) escaped = false;
        else if (character === '\\') escaped = true;
        else if (character === nestedQuote) nestedQuote = '';
      } else if (character === '"' || character === '\'') {
        nestedQuote = character;
      } else if (character in closingDelimiter) {
        stack.push(closingDelimiter[character]);
      } else if (character === '}' || character === ']' || character === ')') {
        if (stack.pop() !== character) throw new Error('Endpoint directive contains mismatched braces.');
        if (stack.length === 0) return { value: source.slice(start, index + 1), next: index + 1 };
      }
      index += 1;
    }
    throw new Error('Endpoint directive contains an unclosed object or array.');
  }

  let end = start;
  while (end < source.length && !/\s/.test(source[end])) end += 1;
  return { value: source.slice(start, end), next: end };
};

const parseAttributes = (source: string): Record<string, string> => {
  const attributes: Record<string, string> = {};
  let index = 0;
  while (index < source.length) {
    while (/\s/.test(source[index] || '')) index += 1;
    if (index >= source.length) break;

    const keyMatch = source.slice(index).match(/^([a-z][a-z0-9_]*)=/i);
    if (!keyMatch) throw new Error('Endpoint attributes must use key=value syntax.');
    const key = keyMatch[1].toLowerCase();
    if (key in attributes) throw new Error(`Endpoint attribute "${key}" is duplicated.`);
    index += keyMatch[0].length;
    const parsedValue = readAttributeValue(source, index);
    attributes[key] = parsedValue.value;
    index = parsedValue.next;
  }
  return attributes;
};

const splitTopLevelValues = (source: string): string[] => {
  const values: string[] = [];
  let start = 0;
  let quote = '';
  let depth = 0;
  let escaped = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === quote) quote = '';
    } else if (character === '"' || character === '\'') {
      quote = character;
    } else if (character === '{' || character === '[' || character === '(') {
      depth += 1;
    } else if (character === '}' || character === ']' || character === ')') {
      depth -= 1;
      if (depth < 0) throw new Error('Endpoint object contains an unexpected closing delimiter.');
    } else if (character === ',' && depth === 0) {
      values.push(source.slice(start, index).trim());
      start = index + 1;
    }
  }
  if (quote || depth !== 0) throw new Error('Endpoint object contains an unclosed quote or delimiter.');
  values.push(source.slice(start).trim());
  return values;
};

const findTopLevelAssignment = (source: string): number => {
  let quote = '';
  let depth = 0;
  let escaped = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === quote) quote = '';
    } else if (character === '"' || character === '\'') {
      quote = character;
    } else if (character === '{' || character === '[' || character === '(') {
      depth += 1;
    } else if (character === '}' || character === ']' || character === ')') {
      depth -= 1;
    } else if ((character === '=' || character === ':') && depth === 0) {
      return index;
    }
  }
  return -1;
};

const parseDirectiveObject = (
  source: string,
  field: 'headers' | 'body',
): Record<string, unknown> => {
  const trimmed = source.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
    throw new Error(`Endpoint ${field} must be written as an object.`);
  }
  const entries = splitTopLevelValues(trimmed.slice(1, -1));
  const result: Record<string, unknown> = {};
  for (const entry of entries) {
    if (!entry) throw new Error(`Endpoint ${field} cannot contain empty fields.`);
    const assignmentIndex = findTopLevelAssignment(entry);
    const rawKey = (assignmentIndex < 0 ? entry : entry.slice(0, assignmentIndex)).trim();
    const key = rawKey.replace(/^(['"])([\s\S]*)\1$/, '$2');
    if (!/^[a-z][a-z0-9_-]*$/i.test(key)) {
      throw new Error(`Endpoint ${field} contains an invalid field name.`);
    }
    if (key in result) throw new Error(`Endpoint ${field} field "${key}" is duplicated.`);
    if (assignmentIndex < 0) {
      if (field !== 'body') throw new Error(`Endpoint ${field} require explicit values.`);
      result[key] = `{${key}}`;
      continue;
    }
    result[key] = parseDirectiveValue(entry.slice(assignmentIndex + 1), field);
  }
  return result;
};

const parseDirectiveValue = (source: string, field: 'headers' | 'body'): unknown => {
  const value = source.trim();
  if (!value) throw new Error('Endpoint directive values cannot be empty.');
  if (value.startsWith('"') || value.startsWith('\'')) {
    const parsed = readAttributeValue(value, 0);
    if (parsed.next !== value.length) throw new Error('Endpoint directive has trailing text after a quoted value.');
    return sanitizeText(parsed.value);
  }
  if (/^\{\s*command\s*=\s*\(/i.test(value)) {
    if (!parseAliasReference(value)) {
      throw new Error('Use {command=(!alias ...)} for request body command references.');
    }
    return value;
  }
  if (
    value.startsWith('{')
    && value.endsWith('}')
    && findClosingDelimiter(value, 0, '{', '}') === value.length - 1
    && (
      /^\{[a-z][a-z0-9_]*(?:\.[a-z0-9_-]+)*\}$/i.test(value)
      || findChatCommandVariableReferences(value).length === 1
      || /^\{(?:math|random|randomunique|if|join|separator|split|count|truncate|uppercase|lowercase|sortlist|username|compareDate)\s*=/i.test(value)
    )
  ) return value;
  if (value.startsWith('{')) return parseDirectiveObject(value, field);
  if (value.startsWith('[') && value.endsWith(']')) {
    const items = splitTopLevelValues(value.slice(1, -1));
    if (items.some((item) => !item)) throw new Error('Endpoint arrays cannot contain empty values.');
    return items.map((item) => parseDirectiveValue(item, field));
  }
  if (/^(?:true|false|null)$/i.test(value)) {
    if (value.toLowerCase() === 'null') return null;
    return value.toLowerCase() === 'true';
  }
  if (/^-?\d+(?:\.\d+)?$/.test(value)) return Number(value);
  return sanitizeText(value);
};

const normalizeEndpointHeaders = (headers: Record<string, unknown>): Record<string, string> => {
  const normalizedHeaders: Record<string, string> = {};
  for (const [name, rawValue] of Object.entries(headers)) {
    if (typeof rawValue !== 'string') throw new Error('Endpoint header values must be strings.');
    normalizedHeaders[name] = sanitizeText(rawValue);
  }
  return normalizedHeaders;
};

/**
 * Whether a hostname parsed by URL is an IP address: URL rewrites every IPv4 form (hex, octal,
 * shortened) to a dotted quad, and only IPv6 hostnames contain ':' (brackets already removed).
 */
const isIpAddress = (hostname: string): boolean => (
  /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':')
);

const validateEndpointUrl = (value: string): void => {
  if (findChatCommandVariableReferences(value).some(
    (name) => getChatCommandVariableDefinition(name)?.sensitive,
  )) {
    throw new Error('Endpoint credentials must not be sent in the URL.');
  }
  if (/[{}]/.test(value.match(/^https:\/\/([^/?#]*)/i)?.[1] || '')) {
    throw new Error('Endpoint URL host cannot contain template variables.');
  }

  let endpointUrl: URL;
  try {
    endpointUrl = new URL(value.replace(/\{[a-z][a-z0-9_]*\}/g, 'placeholder'));
  } catch {
    throw new Error('Endpoint requires a valid HTTPS URL.');
  }
  const hostname = endpointUrl.hostname.toLowerCase().replace(/^\[(.*)\]$/, '$1').replace(/\.$/, '');
  if (
    endpointUrl.protocol !== 'https:'
    || endpointUrl.username
    || endpointUrl.password
    || endpointUrl.hash
    || isIpAddress(hostname)
    || hostname === 'localhost'
    || hostname.endsWith('.localhost')
    || hostname.endsWith('.local')
    || hostname.endsWith('.internal')
  ) {
    throw new Error('Endpoints only support public HTTPS URLs.');
  }
};

// A single space is allowed: positional values are then split on any run of whitespace.
const isValidArgumentSeparator = (value: unknown): value is string => (
  typeof value === 'string'
  && value.length === 1
  && (value === ' ' || !/[A-Za-z0-9\s]/.test(value))
  && !['=', '{', '}', '[', ']', '"', '\'', '\\'].includes(value)
);

const ARGUMENT_PLACEHOLDER_PATTERN = /\{([a-z][a-z0-9_]*)\}/g;
const MAX_DISCORD_MESSAGE_LENGTH = 2_000;
const DEFINITION_KEYS = new Set(['response', 'argumentSeparator', 'optionalArguments', 'request', 'cooldownSeconds', 'discord']);
const DISCORD_KEYS = new Set(['message', 'channelId', 'channelName']);
const REQUEST_KEYS = new Set(['method', 'url', 'headers', 'body', 'error']);

const isRecord = (value: unknown): value is Record<string, unknown> => (
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)
);

const findArgumentPlaceholders = (value: unknown): string[] => (
  [...JSON.stringify(value ?? '').matchAll(ARGUMENT_PLACEHOLDER_PATTERN)]
    .map((match) => match[1])
    .filter((name) => !getChatCommandVariableDefinition(name))
);

/**
 * Argument names of a command, in order of appearance in the request URL and body, the response,
 * and the request error: lowercase {name} placeholders that are not configured variables.
 * Uppercase placeholders stay reserved for runtime context values.
 */
export const getChatCommandArgumentNames = (definition: ChatCommandDefinition): string[] => [...new Set(
  findArgumentPlaceholders([
    definition.request?.url,
    definition.request?.body,
    definition.response,
    definition.discord?.message,
    definition.request?.error,
  ]),
)];

/** Required arguments in order; optional ones can only be set with name=value. */
export const getChatCommandPositionalArgumentNames = (definition: ChatCommandDefinition): string[] => {
  const optionalArguments = new Set(definition.optionalArguments || []);
  return getChatCommandArgumentNames(definition).filter((name) => !optionalArguments.has(name));
};

const validateChatCommandRequest = (request: ChatCommandRequest): void => {
  if (
    !isRecord(request)
    || Object.keys(request).some((key) => !REQUEST_KEYS.has(key))
    || typeof request.url !== 'string'
    || request.url.length > 2_048
    || !isRecord(request.headers)
    || typeof request.error !== 'string'
    || (request.body !== undefined && !isRecord(request.body))
  ) {
    throw new Error('Command request is incomplete.');
  }
  if (!CHAT_COMMAND_REQUEST_METHODS.includes(request.method)) {
    throw new Error('Request method must be GET, POST, PUT, PATCH, or DELETE.');
  }
  validateEndpointUrl(request.url);
  assertDeclaredVariablesAreBraced(JSON.stringify({
    url: request.url,
    headers: request.headers,
    body: request.body,
  }));
  if (!request.error.trim() || request.error.length > 1_000) {
    throw new Error('Command request requires an error template of up to 1000 characters.');
  }
  for (const [name, value] of Object.entries(request.headers)) {
    if (
      !/^[a-z0-9-]+$/i.test(name)
      || DISALLOWED_HEADER_NAMES.has(name.toLowerCase())
      || typeof value !== 'string'
      || /[\r\n]/.test(value)
      || value.length > 4_096
    ) {
      throw new Error(`Request header "${name}" is not allowed.`);
    }
    assertDeclaredVariablesAreBraced(value);
    if (name.toLowerCase() === 'authorization') {
      const references = findChatCommandVariableReferences(value);
      if (!references.some((reference) => getChatCommandVariableDefinition(reference)?.sensitive)) {
        throw new Error('Request Authorization must use a declared sensitive variable.');
      }
    }
  }
  if (
    request.body !== undefined
    && JSON.stringify(request.body).length > MAX_ENDPOINT_RESPONSE_BYTES
  ) {
    throw new Error('Request body is too large.');
  }
  if (findChatCommandVariableReferences(JSON.stringify(request.body || {})).some(
    (name) => getChatCommandVariableDefinition(name)?.sensitive,
  )) {
    throw new Error('Sensitive variables cannot be placed in request bodies.');
  }
  const validateCommandReferences = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(validateCommandReferences);
      return;
    }
    if (typeof value === 'string') {
      if (/^\{\s*command\s*=/i.test(value.trim()) && !parseAliasReference(value)) {
        throw new Error('Use {command=(!alias ...)} for request body command references.');
      }
      return;
    }
    if (!isRecord(value)) return;
    if ('$command' in value || '$subcommand' in value) {
      throw new Error('Use {command=(!alias ...)} for request body command references.');
    }
    Object.values(value).forEach(validateCommandReferences);
  };
  validateCommandReferences(request.body);
};

export const validateDiscordConfig = (discord: DiscordConfig): void => {
  if (
    !isRecord(discord)
    || Object.keys(discord).some((key) => !DISCORD_KEYS.has(key))
    || (discord.message !== undefined && typeof discord.message !== 'string')
    || (discord.channelId !== undefined && !(Number.isInteger(discord.channelId) && discord.channelId > 0))
    || (discord.channelName !== undefined && !(typeof discord.channelName === 'string' && discord.channelName.length <= 100))
  ) {
    throw new Error('Discord only accepts message, channelId, and channelName.');
  }
  if ((discord.message?.length ?? 0) > MAX_DISCORD_MESSAGE_LENGTH) throw new Error('Discord message is too long.');
};

export const validateChatCommandDefinition = (definition: ChatCommandDefinition): void => {
  if (
    !isRecord(definition)
    || Object.keys(definition).some((key) => !DEFINITION_KEYS.has(key))
    || typeof definition.response !== 'string'
  ) {
    throw new Error('Command definition requires a response and only accepts response, argumentSeparator, optionalArguments, request, cooldownSeconds, and discord.');
  }
  if (definition.response.length > MAX_TEMPLATE_LENGTH) throw new Error('Command template is too long.');
  if (definition.argumentSeparator !== undefined && !isValidArgumentSeparator(definition.argumentSeparator)) {
    throw new Error('Command argument separator must be a single space or symbol.');
  }
  if (definition.optionalArguments !== undefined && (
    !Array.isArray(definition.optionalArguments)
    || definition.optionalArguments.some((name) => typeof name !== 'string' || !/^[a-z][a-z0-9_]*$/.test(name))
    || new Set(definition.optionalArguments).size !== definition.optionalArguments.length
  )) {
    throw new Error('Command optional arguments must be unique lowercase argument names.');
  }
  if (definition.discord !== undefined) validateDiscordConfig(definition.discord);
  if (definition.request !== undefined) validateChatCommandRequest(definition.request);
  if (definition.cooldownSeconds !== undefined && !(
    Number.isInteger(definition.cooldownSeconds) && definition.cooldownSeconds >= 1 && definition.cooldownSeconds <= MAX_COMMAND_COOLDOWN_SECONDS
  )) {
    throw new Error(`Command cooldown must be whole seconds from 1 to ${MAX_COMMAND_COOLDOWN_SECONDS}.`);
  }
  if (definition.argumentSeparator !== undefined && getChatCommandArgumentNames(definition).length < 2) {
    throw new Error('Command argument separators require at least two arguments.');
  }
};

/** Parses a definition stored in the database. */
export const parseChatCommandDefinition = (value: string): ChatCommandDefinition => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error('Stored command definition contains invalid JSON.');
  }
  validateChatCommandDefinition(parsed as ChatCommandDefinition);
  return parsed as ChatCommandDefinition;
};

/** Builds a definition with a request from the url=(https://... METHOD attributes) syntax. */
export const parseChatCommandRequestDirective = (value: string): ChatCommandDefinition => {
  const directive = value.trim();
  const match = directive.match(/^url=\(\s*([\s\S]*)\s*\)$/i);
  if (!match) throw new Error('Requests must be declared with url=(...).');

  const positional = match[1].trim().match(
    /^(https:\/\/\S+)\s+(GET|POST|PUT|PATCH|DELETE)(?:\s+([\s\S]*))?$/i,
  );
  if (!positional) {
    throw new Error('Requests must start with an HTTPS URL followed by a method.');
  }
  const [, requestUrl, method, attributeSource = ''] = positional;

  const attributes = parseAttributes(attributeSource);
  const allowedAttributes = new Set([
    'headers',
    'body',
    'optional',
    'separator',
    'response',
    'error',
  ]);
  const unknownAttribute = Object.keys(attributes).find((key) => !allowedAttributes.has(key));
  if (unknownAttribute) throw new Error(`Request attribute "${unknownAttribute}" is not supported.`);

  if (!attributes.response) throw new Error('Requests require a response template.');

  const headers = normalizeEndpointHeaders(
    attributes.headers ? parseDirectiveObject(attributes.headers, 'headers') : {},
  );
  const body = attributes.body ? parseDirectiveObject(attributes.body, 'body') : undefined;
  const definition: ChatCommandDefinition = {
    response: sanitizeText(attributes.response),
    ...(attributes.separator
      ? { argumentSeparator: attributes.separator === ' ' ? ' ' : sanitizeText(attributes.separator) }
      : {}),
    ...(attributes.optional
      ? {
        optionalArguments: attributes.optional.split(',')
          .map((name) => name.trim().toLowerCase())
          .filter(Boolean),
      }
      : {}),
    request: {
      method: method.toUpperCase() as ChatCommandRequestMethod,
      url: requestUrl,
      headers,
      ...(body ? { body } : {}),
      error: attributes.error ? sanitizeText(attributes.error) : DEFAULT_REQUEST_ERROR,
    },
  };
  validateChatCommandDefinition(definition);
  return definition;
};

const parseArgumentInput = (
  value: string,
  positionalArgumentName?: string,
  positionalArgumentNames?: string[],
  argumentSeparator?: string,
): ChatCommandArguments => {
  const argumentsByName: ChatCommandArguments = {};
  if (!value.trim()) return argumentsByName;

  const sections = splitTopLevelCommandSections(value);
  if (
    argumentSeparator
    && positionalArgumentNames?.length
    && !value.match(/^\s*([a-z][a-z0-9_]*)\s*=/i)
  ) {
    const positionalValues = argumentSeparator === ' '
      ? value.trim().split(/\s+/)
      : value.split(argumentSeparator);
    if (positionalValues.length > positionalArgumentNames.length) {
      throw new Error('Command received too many positional arguments.');
    }
    for (const [index, rawValue] of positionalValues.entries()) {
      const sanitizedValue = sanitizeText(rawValue);
      if (!sanitizedValue) continue;
      if (sanitizedValue.length > MAX_ARGUMENT_LENGTH) {
        throw new Error('Command argument is too long.');
      }
      argumentsByName[positionalArgumentNames[index]] = sanitizedValue;
    }
    return argumentsByName;
  }

  for (const [index, section] of sections.entries()) {
    const part = section.trim();
    const match = part.match(/^([a-z][a-z0-9_]*)\s*=\s*(.*)$/i);
    if (!match && (index !== 0 || !positionalArgumentName)) {
      throw new Error('Command arguments must use name=value and / separators.');
    }
    const name = match ? match[1].toLowerCase() : positionalArgumentName!;
    if (name in argumentsByName) throw new Error(`Command argument "${name}" is duplicated.`);
    const rawInput = (match ? match[2] : part).trim();
    const quotedValue = rawInput.match(/^(['"])([\s\S]*)\1$/);
    const rawValue = sanitizeText(quotedValue ? quotedValue[2].replace(/\\(['"])/g, '$1') : rawInput);
    if (!rawValue || rawValue.length > MAX_ARGUMENT_LENGTH) {
      throw new Error(`Command argument "${name}" is empty or too long.`);
    }
    // Arguments are text: a command that needs a list builds it with {split=(...)}.
    argumentsByName[name] = rawValue;
  }
  return argumentsByName;
};

/**
 * Every argument in the order the chat input fills them: the required ones as they appear in the
 * command, then the optional ones in the order the command lists them.
 */
export const getChatCommandInputArgumentNames = (definition: ChatCommandDefinition): string[] => {
  const usedArguments = new Set(getChatCommandArgumentNames(definition));
  return [
    ...getChatCommandPositionalArgumentNames(definition),
    ...(definition.optionalArguments || []).filter((name) => usedArguments.has(name)),
  ];
};

/**
 * Parses what a person typed after a command in the chat. The input is split by the command's
 * separator (/ by default) and each section fills the next argument, in the order of
 * getChatCommandInputArgumentNames: `!game valorant / title / tag1,tag2`. An empty section skips
 * its argument, so it takes its default value. Every section is text, commas included, and nothing
 * is read as name=value; a command that needs a list builds it with {split=({name}, ",")}.
 */
export const parseChatCommandInput = (
  definition: ChatCommandDefinition,
  input: string,
): ChatCommandArguments => {
  const names = getChatCommandInputArgumentNames(definition);
  const argumentsByName: ChatCommandArguments = {};
  if (names.length === 0 || !input.trim()) return argumentsByName;

  const separator = definition.argumentSeparator;
  const sections = separator === ' ' ? input.trim().split(/\s+/) : input.split(separator ?? COMMAND_DELIMITER);
  if (sections.length > names.length) {
    const shownSeparator = separator === ' ' ? 'spaces' : separator ?? COMMAND_DELIMITER;
    throw new ChatCommandArgumentError(
      `This command takes up to ${names.length} argument(s), separated by ${shownSeparator}: ${names.join(', ')}.`,
    );
  }
  for (const [index, rawSection] of sections.entries()) {
    const name = names[index];
    const value = sanitizeText(rawSection);
    if (!value) continue;
    if (value.length > MAX_ARGUMENT_LENGTH) throw new ChatCommandArgumentError(`Command argument "${name}" is too long.`);
    argumentsByName[name] = value;
  }
  return argumentsByName;
};

/**
 * Parses the arguments a template passes to a command ({command=(!alias ...)}): the first section
 * is positional and the others name=value.
 */
export const parseChatCommandArguments = (
  definition: ChatCommandDefinition,
  input: string,
): ChatCommandArguments => {
  if (getChatCommandArgumentNames(definition).length === 0) return {};
  const positional = getChatCommandPositionalArgumentNames(definition);
  return parseArgumentInput(input, positional[0], positional, definition.argumentSeparator);
};

const resolveRequestVariables = async (
  request: ChatCommandRequest,
  channel: ChannelContext | undefined,
): Promise<Record<string, string>> => {
  const serializedRequest = JSON.stringify({
    url: request.url,
    headers: request.headers,
    body: request.body,
  });
  return resolveChatCommandVariables(findChatCommandVariableReferences(serializedRequest), channel);
};

export const getChatCommandBodyDefaultValues = (
  definition: ChatCommandDefinition,
  targetField: string,
  values: Array<string | string[]>,
): ChatCommandArguments => {
  const body = definition.request?.body;
  if (!body) {
    throw new Error('Default values with .field need a command with a request and a body.');
  }
  const bodyFields = Object.keys(body);
  const normalizedTarget = targetField.toLowerCase();
  const directTargetIndex = bodyFields.findIndex((field) => field.toLowerCase() === normalizedTarget);
  if (directTargetIndex < 0) throw new Error(`The field "${targetField}" is not in the request body.`);
  if (values.length > bodyFields.length - directTargetIndex) {
    throw new Error('There are more default values than fields from the given field.');
  }

  return Object.fromEntries(values.map((rawValue, index) => {
    const bodyField = bodyFields[directTargetIndex + index];
    const field = bodyField.toLowerCase();
    const rawValues = Array.isArray(rawValue) ? rawValue : [rawValue];
    if (rawValues.some((item) => typeof item !== 'string' || !sanitizeText(item))) {
      throw new Error(`The default value for "${field}" is empty or not valid.`);
    }
    const sanitizedInput = rawValues.map(sanitizeText);
    return [field, Array.isArray(rawValue) ? sanitizedInput : sanitizedInput[0]];
  }));
};

const parseAliasReference = (
  value: string,
): {
  alias: string;
  argumentsByName?: Record<string, string>;
  rawArguments?: string;
} | undefined => {
  const trimmed = value.trim();
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return undefined;
  try {
    if (findClosingDelimiter(trimmed, 0, '{', '}') !== trimmed.length - 1) return undefined;
  } catch {
    return undefined;
  }
  const inner = trimmed.slice(1, -1).trim();
  const prefixMatch = inner.match(/^command\s*=\s*\(/i);
  if (!prefixMatch) return undefined;
  try {
    if (findClosingDelimiter(inner, prefixMatch[0].length - 1, '(', ')') !== inner.length - 1) {
      return undefined;
    }
  } catch {
    return undefined;
  }
  const commandBody = inner.slice(prefixMatch[0].length, -1).trim();
  const match = commandBody.match(new RegExp(`^(!${CHAT_NAME_SOURCE})(?:\\s+([\\s\\S]+))?$`, 'i'));
  if (!match) return undefined;
  const alias = match[1];
  if (!match[2]) return { alias };
  const rawArguments = match[2].trim();
  let args: string[];
  try {
    args = splitTopLevelCommandSections(rawArguments);
  } catch {
    return { alias, rawArguments };
  }
  const argumentsByName: Record<string, string> = {};
  for (const argument of args) {
    const named = argument.match(/^([a-z][a-z0-9_]*)\s*=\s*([\s\S]+)$/i);
    const placeholder = argument.match(/^\{([a-z][a-z0-9_]*)\}$/i);
    if (named) {
      argumentsByName[named[1]] = named[2].trim();
    } else if (placeholder) {
      argumentsByName[placeholder[1]] = argument;
    } else {
      return { alias, rawArguments };
    }
  }
  return {
    alias,
    argumentsByName,
  };
};

const normalizeEndpointArguments = (
  argumentsByName: ChatCommandArguments,
): ChatCommandArguments => Object.fromEntries(
  Object.entries(argumentsByName).map(([rawName, rawValue]) => {
    const name = rawName.toLowerCase();
    if (!/^[a-z][a-z0-9_]*$/.test(name)) {
      throw new Error(`Endpoint argument "${rawName}" has an invalid name.`);
    }
    const values = Array.isArray(rawValue) ? rawValue : [rawValue];
    if (
      values.some((item) => typeof item !== 'string' || !sanitizeText(item) || item.length > MAX_ARGUMENT_LENGTH)
    ) {
      throw new Error(`Endpoint argument "${name}" is empty or too long.`);
    }
    return [name, Array.isArray(rawValue) ? values.map(sanitizeText) : sanitizeText(rawValue)];
  }),
);

/** The value of what a rehearsal cannot know: a number as text, so it fits anywhere. */
export const REHEARSAL_SAMPLE = '1';

/**
 * Running a template to find its mistakes, without data or effects (rehearseChatTemplate): both sides of
 * each if run, and these answer for what the template names. They throw to reject it.
 */
export interface TemplateRehearsal {
  /** A sample value of a variable or an argument, by its path (`LIST.queue.value.0`). */
  variable: (path: string) => unknown;
  /** A {...} that is nothing the engine knows: when it runs for real, it is written as it is. */
  unknown: (expression: string) => never;
}

type TemplateEvaluationState = {
  operations: number;
  output?: CommandSideOutput;
  rehearsal?: TemplateRehearsal;
  /** What {randomunique=(...)} already gave in this text. */
  drawn?: Set<string>;
};

const consumeTemplateOperation = (state: TemplateEvaluationState, depth: number): void => {
  state.operations += 1;
  // A rehearsal runs more than a real run ever does.
  if ((!state.rehearsal && state.operations > MAX_TEMPLATE_OPERATIONS) || depth > MAX_TEMPLATE_DEPTH) {
    throw new Error('Command template exceeded its evaluation limits.');
  }
};

const findClosingDelimiter = (
  source: string,
  start: number,
  opening: string,
  closing: string,
): number => {
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let index = start; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === quote) quote = '';
      continue;
    }
    if (character === '"' || character === '\'') {
      quote = character;
    } else if (character === opening) {
      depth += 1;
    } else if (character === closing) {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  throw new Error('Command template contains an unclosed expression.');
};

const resolveTemplateVariable = (path: string, context: Record<string, unknown>): unknown => {
  const segments = path.split('.');
  const rootName = segments.shift() || '';
  // List names are stored in lowercase, so {LIST.Cola...} finds the list cola.
  if (rootName === 'LIST' && segments[0]) segments[0] = segments[0].toLowerCase();
  if (rootName === RUNTIME_VARIABLES.COUNTER && context.COUNTER) {
    const counters = context.COUNTER as TemplateCounters;
    if (!segments.length) return counters.own;
    return segments.length === 1 ? counters.of(segments[0]) : undefined;
  }
  let current = context[rootName];
  if (current === undefined) {
    const argumentRecord = context.ENDPOINT_ARGUMENT;
    if (
      segments.length === 0
      && argumentRecord
      && typeof argumentRecord === 'object'
    ) {
      current = (argumentRecord as Record<string, unknown>)[rootName.toLowerCase()];
    }
  }
  return resolvePathSegments(current, segments);
};

const resolvePathSegments = (start: unknown, segments: string[]): unknown => {
  let current = start;
  for (const segment of segments) {
    if (segment === '__proto__' || segment === 'prototype' || segment === 'constructor') return undefined;
    if (Array.isArray(current) && /^\d+$/.test(segment)) {
      current = current[Number(segment)];
    } else if (Array.isArray(current)) {
      current = current.map((item) => (
        item && typeof item === 'object' && Object.prototype.hasOwnProperty.call(item, segment)
          ? (item as Record<string, unknown>)[segment] ?? 'void'
          : 'void'
      ));
    } else if (current && typeof current === 'object'
      && Object.prototype.hasOwnProperty.call(current, segment)) {
      current = (current as Record<string, unknown>)[segment];
    } else {
      return undefined;
    }
  }
  return current;
};

/**
 * Selects the element whose `key` matches. Supports an array of objects and the LIST projection,
 * where each field is an array of values aligned by position (LIST.nombre.campo[i]).
 */
const findByKey = (source: unknown, key: string): Record<string, unknown> | undefined => {
  if (Array.isArray(source)) {
    const found = source.find((item) => (
      item && typeof item === 'object' && String((item as Record<string, unknown>).key) === key
    ));
    return found as Record<string, unknown> | undefined;
  }
  if (!source || typeof source !== 'object') return undefined;
  const projection = source as Record<string, unknown>;
  if (!Array.isArray(projection.key)) return undefined;
  const index = projection.key.findIndex((value) => String(value) === key);
  if (index < 0) return undefined;
  const item = Object.create(null) as Record<string, unknown>;
  for (const [field, values] of Object.entries(projection)) {
    if (Array.isArray(values)) item[field] = values[index];
  }
  return item;
};

const FIND_PATH_PATTERN = /^([A-Za-z_][A-Za-z0-9_-]*(?:\.[A-Za-z0-9_-]+)*)\.find\(/;

export const findComparison = (source: string): { index: number; operator: string } | undefined => {
  let quote = '';
  let escaped = false;
  const closers: string[] = [];
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === quote) quote = '';
      continue;
    }
    if (character === '"' || character === '\'') {
      quote = character;
    } else if (character in pairs) {
      closers.push(pairs[character]);
    } else if (character === ')' || character === ']' || character === '}') {
      closers.pop();
    } else if (closers.length === 0) {
      const operator = ['>=', '<=', '==', '!=', '>', '<']
        .find((candidate) => source.startsWith(candidate, index));
      if (operator) return { index, operator };
    }
  }
  return undefined;
};

/**
 * Separates a list function's arguments at each top-level comma. A quote groups only when it opens an
 * argument, so "a, b" is one argument and an apostrophe inside a text, as in it's, is just a letter.
 */
const splitListFunctionArguments = (source: string): string[] => {
  const values: string[] = [];
  let start = 0;
  let quote = '';
  let escaped = false;
  let depth = 0;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === quote) quote = '';
    } else if ((character === '"' || character === '\'') && !source.slice(start, index).trim()) {
      quote = character;
    } else if (character === '{' || character === '[' || character === '(') {
      depth += 1;
    } else if (character === '}' || character === ']' || character === ')') {
      depth -= 1;
    } else if (character === ',' && depth === 0) {
      values.push(source.slice(start, index).trim());
      start = index + 1;
    }
  }
  if (quote || depth !== 0) throw new Error('A list function has an unclosed quote or delimiter.');
  values.push(source.slice(start).trim());
  return values;
};

const QUOTED_ARGUMENT = /^(['"])([\s\S]*)\1$/;
const unquoteArgument = (argument: string): string | undefined => {
  const quoted = QUOTED_ARGUMENT.exec(argument);
  return quoted ? quoted[2].replace(/\\(['"\\])/g, '$1') : undefined;
};

/**
 * The arguments of a list function, rendered one after the other. The expiration action of addlist
 * runs later for each expired item, with {ITEM...}, so it is kept as written.
 */
const renderListFunctionArguments = async (
  command: ListCommand,
  body: string,
  render: (template: string) => Promise<string>,
): Promise<string[]> => {
  const parameters = splitListFunctionArguments(body);
  const values: string[] = [];
  for (const [index, parameter] of parameters.entries()) {
    const actionIndex = values[1]?.trim().startsWith('{') ? 3 : 2;
    if (command === ADMIN_COMMANDS.ADD_LIST && index === actionIndex) {
      values.push(unquoteArgument(parameter) ?? parameter);
    } else {
      values.push(await render(unquoteArgument(parameter) ?? parameter));
    }
  }
  return values;
};

export const TEMPLATE_FUNCTION_NAMES: readonly string[] = [
  'math', 'random', 'randomunique', 'if', 'join', 'separator', 'split', 'count', 'truncate', 'uppercase', 'lowercase', 'sortlist',
  'username', 'compareDate',
  'command', 'withevent', 'silent', 'delay', ...LIST_FUNCTION_NAMES,
];
const TEMPLATE_FUNCTION_PATTERN = new RegExp(`^(${TEMPLATE_FUNCTION_NAMES.join('|')})\\s*=\\s*\\(`, 'i');
const isListFunctionName = (name: string): boolean => LIST_FUNCTION_NAMES.includes(name);

const VARIABLE_PATH_PATTERN = /^[A-Za-z_][A-Za-z0-9_.-]*$/;

/** Whether what is between braces means something to the engine, and not just text it would write. */
const isKnownExpression = (rawExpression: string): boolean => {
  const expression = rawExpression.trim();
  const closesAtEnd = (start: number, opening: string, closing: string): boolean => (
    findClosingDelimiter(expression, start, opening, closing) === expression.length - 1
  );
  const functionMatch = TEMPLATE_FUNCTION_PATTERN.exec(expression);
  if (functionMatch) return closesAtEnd(functionMatch[0].length - 1, '(', ')');
  return !expression
    || VARIABLE_PATH_PATTERN.test(expression)
    || FIND_PATH_PATTERN.test(expression)
    || /^-?(?:\d+\.?\d*|\.\d+)$/.test(expression)
    || /^"(?:\\.|[^"\\])*"\s*:/.test(expression)
    || /^(['"])[\s\S]*\1$/.test(expression)
    || (expression.startsWith('{') && closesAtEnd(0, '{', '}'));
};

const evaluateCommandExpression = async (
  rawExpression: string,
  context: Record<string, unknown>,
  state: TemplateEvaluationState,
  depth: number,
  resolveTemplateCommand?: TemplateCommandResolver,
): Promise<unknown> => {
  consumeTemplateOperation(state, depth);
  const expression = rawExpression.trim();
  if (!expression) return '';

  const functionPrefixMatch = expression.match(TEMPLATE_FUNCTION_PATTERN);
  if (
    functionPrefixMatch
    && findClosingDelimiter(expression, functionPrefixMatch[0].length - 1, '(', ')') === expression.length - 1
  ) {
    const normalizedFunctionName = functionPrefixMatch[1].toLowerCase();
    const body = expression.slice(functionPrefixMatch[0].length, -1);
    if (normalizedFunctionName === 'silent') {
      const text = sanitizeText(await renderTemplateInternal(body, context, state, depth + 1, resolveTemplateCommand));
      if (text) state.output?.silent.push(text);
      return '';
    }
    if (normalizedFunctionName === 'delay') {
      if (!state.output) throw new Error('delay is only available in command responses.');
      const match = DELAY_PATTERN.exec(body);
      if (!match) throw new Error('delay requires the seconds as a number and the text, separated by /.');
      const delaySeconds = Number(match[1]);
      if (delaySeconds < MIN_DELAY_SECONDS || delaySeconds > MAX_DELAY_SECONDS) {
        throw new Error(`delay seconds must be between ${MIN_DELAY_SECONDS} and ${MAX_DELAY_SECONDS}.`);
      }
      if (state.output.delayed.length >= MAX_DELAYED_RESPONSES) {
        throw new Error(`A command can schedule at most ${MAX_DELAYED_RESPONSES} delayed messages.`);
      }
      const text = toChatResponse(
        await renderTemplateInternal(match[2].trim(), context, state, depth + 1, resolveTemplateCommand),
      );
      if (text) state.output.delayed.push({ delaySeconds, text });
      return '';
    }
    if (normalizedFunctionName === 'command' || normalizedFunctionName === 'withevent') {
      if (!resolveTemplateCommand) {
        throw new Error('Command references are not available in this context.');
      }
      const match = body.trim().match(new RegExp(`^!(${CHAT_NAME_SOURCE})(?:\\s+([\\s\\S]*))?$`, 'i'));
      if (!match) {
        throw new Error(`Command references must use {${normalizedFunctionName}=(!alias ...)} syntax.`);
      }
      const alias = `!${match[1].toLowerCase()}`;
      const rawArguments = match[2]?.trim() || '';
      return resolveTemplateCommand(
        alias,
        rawArguments,
        (templateText) => renderTemplateInternal(
          templateText,
          context,
          state,
          depth + 1,
          resolveTemplateCommand,
        ),
        { withEvent: normalizedFunctionName === 'withevent' },
      );
    }
    if (isListFunctionName(normalizedFunctionName)) {
      if (!resolveTemplateCommand) {
        throw new Error('List functions are not available in this context.');
      }
      const command = `!${normalizedFunctionName}` as ListCommand;
      const render = (templateText: string) => renderTemplateInternal(
        templateText,
        context,
        state,
        depth + 1,
        resolveTemplateCommand,
      );
      const listArguments = await renderListFunctionArguments(command, body, render);
      return resolveTemplateCommand(command, '', render, { listArguments });
    }
    if (normalizedFunctionName === 'join' || normalizedFunctionName === 'separator' || normalizedFunctionName === 'split') {
      const parameters = splitTopLevelValues(body);
      if (parameters.length !== 2) {
        throw new Error(`${normalizedFunctionName} expressions require a value and a separator.`);
      }
      const value = await evaluateCommandExpression(parameters[0], context, state, depth + 1, resolveTemplateCommand);
      const separator = await evaluateCommandExpression(parameters[1], context, state, depth + 1, resolveTemplateCommand);
      if (typeof separator !== 'string' || separator.length === 0) {
        throw new Error(`${normalizedFunctionName} expressions require a non-empty string separator.`);
      }
      if (normalizedFunctionName === 'join' || normalizedFunctionName === 'separator') {
        return Array.isArray(value) ? value.map(String).join(separator) : String(value ?? '');
      }
      // Each item without its spaces, and no empty items. Nothing to split gives no value, so a
      // request body leaves the field out, as with an optional argument that was not sent.
      if (Array.isArray(value)) return value.map(String);
      const items = String(value ?? '').split(separator).map((item) => sanitizeText(item)).filter(Boolean);
      return items.length > 0 ? items : undefined;
    }
    if (normalizedFunctionName === 'sortlist') {
      const parameters = splitTopLevelValues(body);
      if (parameters.length < 4 || parameters.length > 6) {
        throw new Error('sortlist requires values, sort property, separator, direction, optional text or number type, and optional numbered flag.');
      }
      // A list field that no element has yet (for example, an empty list) resolves to "": treat it as no values.
      const asValues = (value: unknown): unknown => {
        if (state.rehearsal) return Array.isArray(value) ? value : [value];
        return value === '' || value === undefined ? [] : value;
      };
      const values = asValues(await evaluateCommandExpression(parameters[0], context, state, depth + 1, resolveTemplateCommand));
      const sortKeys = asValues(await evaluateCommandExpression(parameters[1], context, state, depth + 1, resolveTemplateCommand));
      const separator = await evaluateCommandExpression(parameters[2], context, state, depth + 1, resolveTemplateCommand);
      const readOption = (input: string): string => {
        const trimmed = input.trim();
        const quoted = trimmed.match(/^(['"])([\s\S]*)\1$/);
        return (quoted ? quoted[2] : trimmed).toLowerCase();
      };
      const direction = readOption(parameters[3]);
      const sortType = parameters[4] ? readOption(parameters[4]) : 'text';
      const numbering = parameters[5] ? readOption(parameters[5]) : '';
      if (numbering && numbering !== 'numbered') throw new Error('sortlist only accepts "numbered" as its sixth option.');
      if (!Array.isArray(values) || !Array.isArray(sortKeys) || values.length !== sortKeys.length) {
        throw new Error('sortlist values and sort property must be arrays of equal length.');
      }
      if (typeof separator !== 'string' || !separator) throw new Error('sortlist requires a non-empty separator.');
      if (!['asc', 'desc'].includes(direction)) throw new Error('sortlist direction must be asc or desc.');
      if (!['text', 'number'].includes(sortType)) throw new Error('sortlist type must be text or number.');
      const indexed = values.map((value, index) => ({ value, key: sortKeys[index], index }));
      indexed.sort((left, right) => {
        const leftMissing = left.key === 'void' || left.key === null || left.key === undefined || (sortType === 'number' && !Number.isFinite(Number(left.key)));
        const rightMissing = right.key === 'void' || right.key === null || right.key === undefined || (sortType === 'number' && !Number.isFinite(Number(right.key)));
        if (leftMissing !== rightMissing) return leftMissing ? 1 : -1;
        let compared = sortType === 'number'
          ? Number(left.key) - Number(right.key)
          : String(left.key ?? '').localeCompare(String(right.key ?? ''), undefined, { numeric: true, sensitivity: 'base' });
        if (direction === 'desc') compared *= -1;
        return compared || left.index - right.index;
      });
      return indexed
        .map(({ value }, position) => (numbering ? `${position + 1}. ${String(value)}` : value))
        .join(separator);
    }
    if (normalizedFunctionName === 'username') {
      const value = await renderTemplateInternal(body.trim(), context, state, depth + 1, resolveTemplateCommand);
      return normalizeTwitchUsername(value) || '';
    }
    if (normalizedFunctionName === 'uppercase' || normalizedFunctionName === 'lowercase') {
      const text = await renderTemplateInternal(body.trim(), context, state, depth + 1, resolveTemplateCommand);
      return normalizedFunctionName === 'uppercase' ? text.toUpperCase() : text.toLowerCase();
    }
    if (normalizedFunctionName === 'count') {
      return (await evaluateListArgument('count', body, context, state, depth + 1, resolveTemplateCommand)).length;
    }
    if (normalizedFunctionName === 'randomunique') {
      const values = await evaluateListArgument('randomunique', body, context, state, depth + 1, resolveTemplateCommand);
      const drawn = state.drawn ??= new Set();
      const left = values.filter((value) => !drawn.has(String(value)));
      if (!left.length) return '';
      const value = left[randomInt(0, left.length)];
      drawn.add(String(value));
      return value;
    }
    if (normalizedFunctionName === 'comparedate') {
      const parameters = splitTopLevelValues(body);
      if (parameters.length < 2 || parameters.length > 3) throw new Error('compareDate requires two dates and an optional language separated by commas.');
      const language = parameters[2]?.trim().toLowerCase() === 'en' ? 'en' : 'es';
      const parseDate = async (parameter: string): Promise<Date | undefined> => {
        const value = (await renderTemplateInternal(parameter, context, state, depth + 1, resolveTemplateCommand)).trim().replace(/!$/, '');
        const numeric = /^-?\d+(?:\.\d+)?$/.test(value) ? Number(value) : undefined;
        const timestamp = numeric === undefined
          ? Date.parse(value)
          : numeric < 1_000_000_000_000 ? numeric * 1_000 : numeric;
        const date = new Date(timestamp);
        return Number.isFinite(date.getTime()) ? date : undefined;
      };
      const first = await parseDate(parameters[0]);
      const second = await parseDate(parameters[1]);
      if (!first || !second) return '';
      const start = first.getTime() <= second.getTime() ? first : second;
      const end = first.getTime() <= second.getTime() ? second : first;
      let cursor = new Date(start);
      const addMonths = (date: Date, count: number): Date => {
        const result = new Date(date);
        const day = result.getUTCDate();
        result.setUTCDate(1);
        result.setUTCMonth(result.getUTCMonth() + count);
        const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
        result.setUTCDate(Math.min(day, lastDay));
        return result;
      };
      const addYears = (date: Date, count: number): Date => addMonths(date, count * 12);
      let years = end.getUTCFullYear() - cursor.getUTCFullYear();
      while (years > 0 && addYears(cursor, years).getTime() > end.getTime()) years -= 1;
      cursor = addYears(cursor, years);
      let months = (end.getUTCFullYear() - cursor.getUTCFullYear()) * 12 + end.getUTCMonth() - cursor.getUTCMonth();
      while (months > 0 && addMonths(cursor, months).getTime() > end.getTime()) months -= 1;
      cursor = addMonths(cursor, months);
      let remainder = end.getTime() - cursor.getTime();
      const days = Math.floor(remainder / 86_400_000); remainder %= 86_400_000;
      const hours = Math.floor(remainder / 3_600_000); remainder %= 3_600_000;
      const minutes = Math.floor(remainder / 60_000); remainder %= 60_000;
      const seconds = Math.floor(remainder / 1_000);
      const units: [number, string, string][] = language === 'en'
        ? [[years, 'year', 'years'], [months, 'month', 'months'], [days, 'day', 'days'], [hours, 'hour', 'hours'], [minutes, 'minute', 'minutes'], [seconds, 'second', 'seconds']]
        : [[years, 'año', 'años'], [months, 'mes', 'meses'], [days, 'día', 'días'], [hours, 'hora', 'horas'], [minutes, 'minuto', 'minutos'], [seconds, 'segundo', 'segundos']];
      const parts = units.filter(([amount]) => amount > 0).map(([amount, singular, plural]) => `${amount} ${amount === 1 ? singular : plural}`);
      if (!parts.length) return language === 'en' ? 'less than a second' : 'menos de un segundo';
      const duration = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} ${language === 'en' ? 'and' : 'y'} ${parts[parts.length - 1]}`;
      return duration;
    }
    if (normalizedFunctionName === 'truncate') {
      const parameters = splitTopLevelCommandSections(body);
      if (parameters.length !== 2) {
        throw new Error('truncate requires a string and a character limit separated by /.');
      }
      const value = await evaluateCommandExpression(parameters[0], context, state, depth + 1, resolveTemplateCommand);
      const limit = await parseNumberExpressionValue(parameters[1], context, state, depth + 1, resolveTemplateCommand);
      if (typeof value !== 'string' || !Number.isSafeInteger(limit) || limit < 0) {
        throw new Error('truncate requires a string and a non-negative integer character limit.');
      }
      return [...value].slice(0, limit).join('');
    }
    if (normalizedFunctionName === 'math') {
      return evaluateMathExpression(body, context, state, depth + 1, resolveTemplateCommand);
    }
    if (normalizedFunctionName === 'random') {
      return evaluateRandomExpression(body, context, state, depth + 1, resolveTemplateCommand);
    }
    return evaluateIfExpression(body, context, state, depth + 1, resolveTemplateCommand);
  }

  if (expression.startsWith('{') && expression.endsWith('}')) {
    const closingIndex = findClosingDelimiter(expression, 0, '{', '}');
    if (closingIndex === expression.length - 1) {
      if (state.rehearsal && !isKnownExpression(expression.slice(1, -1))) state.rehearsal.unknown(expression.slice(1, -1));
      return evaluateCommandExpression(
        expression.slice(1, -1),
        context,
        state,
        depth + 1,
        resolveTemplateCommand,
      );
    }
  }
  if (/^\s*"(?:\\.|[^"\\])*"\s*:/.test(expression)) {
    return `{${await renderTemplateInternal(expression, context, state, depth + 1, resolveTemplateCommand)}}`;
  }
  const quoted = expression.match(/^(['"])([\s\S]*)\1$/);
  if (quoted) {
    return renderTemplateInternal(
      quoted[2].replace(/\\(['"\\])/g, '$1'),
      context,
      state,
      depth + 1,
      resolveTemplateCommand,
    );
  }
  if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(expression)) return Number(expression);
  if (/^(?:true|false)$/i.test(expression)) return expression.toLowerCase() === 'true';

  if (VARIABLE_PATH_PATTERN.test(expression)) {
    if (state.rehearsal) return state.rehearsal.variable(expression);
    return resolveTemplateVariable(expression, context) ?? '';
  }
  // LIST.nombre.find(key).campo: the key is rendered as text, so it can be literal or {VARIABLE}.
  const findMatch = FIND_PATH_PATTERN.exec(expression);
  if (findMatch) {
    const openIndex = findMatch[0].length - 1;
    const closeIndex = findClosingDelimiter(expression, openIndex, '(', ')');
    const rest = expression.slice(closeIndex + 1);
    if (/^(?:\.[A-Za-z0-9_-]+)*$/.test(rest)) {
      const key = (await renderTemplateInternal(
        expression.slice(openIndex + 1, closeIndex).trim(),
        context,
        state,
        depth + 1,
        resolveTemplateCommand,
      )).trim();
      if (state.rehearsal) {
        state.rehearsal.variable(`${findMatch[1]}.${rest.split('.')[1] ?? 'key'}`);
        return REHEARSAL_SAMPLE;
      }
      const item = findByKey(resolveTemplateVariable(findMatch[1], context), key);
      return resolvePathSegments(item, rest.split('.').filter(Boolean)) ?? '';
    }
  }
  return renderTemplateInternal(expression, context, state, depth + 1, resolveTemplateCommand);
};

/** Variables and arguments arrive as text, so numeric strings such as "15" count as numbers. */
const toNumericValue = (value: unknown): number | undefined => {
  const numericValue = typeof value === 'string' && /^\s*-?(?:\d+\.?\d*|\.\d+)\s*$/.test(value)
    ? Number(value)
    : value;
  return typeof numericValue === 'number' && Number.isFinite(numericValue) ? numericValue : undefined;
};

const parseNumberExpressionValue = async (
  source: string,
  context: Record<string, unknown>,
  state: TemplateEvaluationState,
  depth: number,
  resolveTemplateCommand?: TemplateCommandResolver,
): Promise<number> => {
  const value = await evaluateCommandExpression(source, context, state, depth + 1, resolveTemplateCommand);
  const numericValue = toNumericValue(value);
  if (numericValue === undefined) {
    throw new Error('Math and random expressions require finite numeric values.');
  }
  return numericValue;
};

class MathExpressionParser {
  private index = 0;

  constructor(
    private readonly source: string,
    private readonly context: Record<string, unknown>,
    private readonly state: TemplateEvaluationState,
    private readonly depth: number,
    private readonly resolveTemplateCommand?: TemplateCommandResolver,
  ) {
    if (source.length > MAX_TEMPLATE_LENGTH) throw new Error('Math expression is too long.');
  }

  async parse(): Promise<number> {
    const result = await this.parseExpression();
    this.skipWhitespace();
    if (this.index !== this.source.length || !Number.isFinite(result)) {
      throw new Error('Math expression is invalid or does not produce a finite number.');
    }
    return result;
  }

  private async parseExpression(): Promise<number> {
    let result = await this.parseTerm();
    while (true) {
      this.skipWhitespace();
      const operator = this.source[this.index];
      if (operator !== '+' && operator !== '-') return result;
      this.index += 1;
      consumeTemplateOperation(this.state, this.depth);
      const right = await this.parseTerm();
      result = operator === '+' ? result + right : result - right;
    }
  }

  private async parseTerm(): Promise<number> {
    let result = await this.parseFactor();
    while (true) {
      this.skipWhitespace();
      const operator = this.source[this.index];
      if (operator !== '*' && operator !== '/') return result;
      this.index += 1;
      consumeTemplateOperation(this.state, this.depth);
      const right = await this.parseFactor();
      // In a rehearsal the zero comes from the samples, unless it is written.
      if (operator === '/' && right === 0 && this.state.rehearsal && this.source.includes('{')) return result;
      if (operator === '/' && right === 0) throw new Error('Math expression cannot divide by zero.');
      result = operator === '*' ? result * right : result / right;
    }
  }

  private async parseFactor(): Promise<number> {
    this.skipWhitespace();
    const character = this.source[this.index];
    if (character === '+' || character === '-') {
      this.index += 1;
      const operand = await this.parseFactor();
      return character === '-' ? -operand : operand;
    }
    if (character === '(') {
      this.index += 1;
      const result = await this.parseExpression();
      this.skipWhitespace();
      if (this.source[this.index] !== ')') throw new Error('Math expression contains an unclosed parenthesis.');
      this.index += 1;
      return result;
    }
    if (character === '{') {
      const closingIndex = findClosingDelimiter(this.source, this.index, '{', '}');
      const expression = this.source.slice(this.index, closingIndex + 1);
      this.index = closingIndex + 1;
      return parseNumberExpressionValue(
        expression,
        this.context,
        this.state,
        this.depth + 1,
        this.resolveTemplateCommand,
      );
    }
    const numberMatch = this.source.slice(this.index).match(/^(?:\d+\.?\d*|\.\d+)/);
    if (!numberMatch) throw new Error('Math expression contains an invalid value.');
    this.index += numberMatch[0].length;
    return Number(numberMatch[0]);
  }

  private skipWhitespace(): void {
    while (/\s/.test(this.source[this.index] || '')) this.index += 1;
  }
}

const evaluateMathExpression = (
  source: string,
  context: Record<string, unknown>,
  state: TemplateEvaluationState,
  depth: number,
  resolveTemplateCommand?: TemplateCommandResolver,
): Promise<number> => new MathExpressionParser(source, context, state, depth, resolveTemplateCommand).parse();

const parseBooleanComparable = (value: unknown): boolean | undefined => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string' && /^(?:true|false)$/i.test(value.trim())) {
    return value.trim().toLowerCase() === 'true';
  }
  return undefined;
};

const parseNumberComparable = (value: unknown): number | undefined => {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && /^\s*-?\d+(?:\.\d+)?\s*$/.test(value)) return Number(value);
  return undefined;
};

const IF_BRANCH_BARE_WORD_PATTERN = /^\s*[A-Za-z_][A-Za-z0-9_.-]*\s*$/;

const evaluateTextValue = async (
  source: string,
  context: Record<string, unknown>,
  state: TemplateEvaluationState,
  depth: number,
  resolveTemplateCommand?: TemplateCommandResolver,
): Promise<unknown> => {
  if (IF_BRANCH_BARE_WORD_PATTERN.test(source) && !/^\s*(?:true|false)\s*$/i.test(source)) {
    consumeTemplateOperation(state, depth);
    return source.trim();
  }
  return evaluateCommandExpression(source, context, state, depth, resolveTemplateCommand);
};

const isMissingValue = (value: unknown): boolean => (
  value === undefined || value === null || value === 'void' || (Array.isArray(value) && !value.length)
);

/** The condition and both texts of an if. A text may have slashes (a link, 24/7) when the ones that separate have spaces. */
const splitIfSections = (source: string): string[] => {
  const sections = splitTopLevelCommandSections(source);
  return sections.length > 3 ? splitTopLevelCommandSections(source, { spaced: true }) : sections;
};

const evaluateIfExpression = async (
  source: string,
  context: Record<string, unknown>,
  state: TemplateEvaluationState,
  depth: number,
  resolveTemplateCommand?: TemplateCommandResolver,
): Promise<unknown> => {
  const sections = splitIfSections(source);
  if (sections.length !== 3) throw new Error('if requires a condition and true/false values separated by /.');
  const comparison = findComparison(sections[0]);
  if (!comparison) throw new Error('if conditions require a comparison operator.');
  const left = await evaluateCommandExpression(
    sections[0].slice(0, comparison.index),
    context,
    state,
    depth + 1,
    resolveTemplateCommand,
  );
  const right = await evaluateCommandExpression(
    sections[0].slice(comparison.index + comparison.operator.length),
    context,
    state,
    depth + 1,
    resolveTemplateCommand,
  );
  if ([[left, right], [right, left]].some(([list, other]) => Array.isArray(list) && other !== '' && !isMissingValue(other))) {
    throw new Error('if cannot compare a whole list: only with void, to know whether it is empty. One item is {LIST.name.find(key).value}.');
  }
  if (state.rehearsal) {
    const whenTrue = await evaluateTextValue(sections[1], context, state, depth + 1, resolveTemplateCommand);
    await evaluateTextValue(sections[2], context, state, depth + 1, resolveTemplateCommand);
    return whenTrue;
  }
  let order: number;
  // An empty text is what void and a value that is not there give: next to a text it is compared as one.
  const leftMissing = isMissingValue(left) || (left === '' && typeof right !== 'string');
  const rightMissing = isMissingValue(right) || (right === '' && typeof left !== 'string');
  const leftBoolean = parseBooleanComparable(left);
  const rightBoolean = parseBooleanComparable(right);
  const leftNumber = parseNumberComparable(left);
  const rightNumber = parseNumberComparable(right);
  if (leftMissing || rightMissing) {
    order = leftMissing === rightMissing ? 0 : leftMissing ? -1 : 1;
  } else if (leftNumber !== undefined && rightNumber !== undefined) {
    order = leftNumber === rightNumber ? 0 : leftNumber < rightNumber ? -1 : 1;
  } else if (typeof left === 'string' && typeof right === 'string') {
    order = left.trim().toLocaleLowerCase('es').localeCompare(
      right.trim().toLocaleLowerCase('es'),
      'es',
    );
  } else if (
    (typeof left === 'boolean' || typeof right === 'boolean')
    && leftBoolean !== undefined
    && rightBoolean !== undefined
  ) {
    order = leftBoolean === rightBoolean ? 0 : leftBoolean ? 1 : -1;
  } else {
    throw new Error('if comparisons require two numbers, strings, or booleans of the same type.');
  }
  const isMatch = {
    '==': order === 0,
    '!=': order !== 0,
    '>': order > 0,
    '<': order < 0,
    '>=': order >= 0,
    '<=': order <= 0,
  }[comparison.operator];
  return evaluateTextValue(
    sections[isMatch ? 1 : 2],
    context,
    state,
    depth + 1,
    resolveTemplateCommand,
  );
};

/** The values of a function that takes only a list. A list without items, or one that does not exist, has none. */
const evaluateListArgument = async (
  name: string,
  source: string,
  context: Record<string, unknown>,
  state: TemplateEvaluationState,
  depth: number,
  resolveTemplateCommand?: TemplateCommandResolver,
): Promise<unknown[]> => {
  const parameters = splitTopLevelValues(source);
  const value = parameters.length === 1
    ? await evaluateCommandExpression(parameters[0], context, state, depth, resolveTemplateCommand)
    : undefined;
  if (Array.isArray(value)) return value;
  if (parameters.length !== 1 || (value !== '' && value !== undefined && !state.rehearsal)) {
    throw new Error(`${name} requires one list of values, such as {LIST.name.value}.`);
  }
  return [];
};

const evaluateRandomExpression = async (
  source: string,
  context: Record<string, unknown>,
  state: TemplateEvaluationState,
  depth: number,
  resolveTemplateCommand?: TemplateCommandResolver,
): Promise<unknown> => {
  const choices = splitTopLevelValues(source);
  if (choices.length === 1) {
    // {random=({LIST.raffle.value})}: one of them, all with the same chance. Nothing when there are none.
    const values = await evaluateCommandExpression(choices[0], context, state, depth + 1, resolveTemplateCommand);
    if (Array.isArray(values)) return values.length ? values[randomInt(0, values.length)] : '';
    if (values === '' || values === undefined || (state.rehearsal && values === REHEARSAL_SAMPLE)) return '';
  }
  if (choices.length < 2 || choices.length > 20) {
    throw new Error('random requires between two and twenty choices.');
  }
  if (choices.every((choice) => findTopLevelCharacter(choice, ':') < 0)) {
    const values: unknown[] = [];
    for (const choice of choices) {
      values.push(await evaluateTextValue(choice, context, state, depth + 1, resolveTemplateCommand));
    }
    // Without percentages every choice has the same chance, but two numbers are a range.
    if (choices.length > 2) return values[randomInt(0, values.length)];
    // A bound may be the name of a variable without its braces: {random=(1,sides)}.
    const [min, max] = values.map((value, index) => toNumericValue(value) ?? (
      !state.rehearsal && VARIABLE_PATH_PATTERN.test(choices[index])
        ? toNumericValue(resolveTemplateVariable(choices[index], context))
        : undefined
    ));
    // The samples of a rehearsal are numbers, whatever the real values are.
    if (state.rehearsal && source.includes('{')) return values[0];
    if (min === undefined && max === undefined) return values[randomInt(0, values.length)];
    if (min === undefined || max === undefined) {
      throw new Error('random requires two numbers or two texts, not one of each.');
    }
    if (
      !Number.isSafeInteger(min)
      || !Number.isSafeInteger(max)
      || min > max
      || max - min > 1_000_000
    ) {
      throw new Error('random ranges require safe integers and may span at most 1,000,000 values.');
    }
    return randomInt(min, max + 1);
  }

  const weightedChoices: Array<{ value: unknown; weight: number }> = [];
  for (const [index, choice] of choices.entries()) {
    const colon = findTopLevelCharacter(choice, ':');
    if (index === choices.length - 1) {
      if (colon >= 0) throw new Error('The final weighted random choice receives the remaining probability.');
      weightedChoices.push({
        value: await evaluateTextValue(choice, context, state, depth + 1, resolveTemplateCommand),
        weight: 0,
      });
      continue;
    }
    if (colon < 0) throw new Error('Each weighted random choice except the last requires value:probability.');
    const value = await evaluateTextValue(choice.slice(0, colon), context, state, depth + 1, resolveTemplateCommand);
    const weight = await parseNumberExpressionValue(choice.slice(colon + 1), context, state, depth + 1, resolveTemplateCommand);
    if (weight <= 0 || weight > 100) throw new Error('Random probabilities must be greater than 0 and at most 100.');
    weightedChoices.push({ value, weight });
  }
  const declaredWeight = weightedChoices.slice(0, -1).reduce((total, choice) => total + choice.weight, 0);
  if (declaredWeight >= 100) {
    throw new Error('The declared random probabilities must total less than 100 so the final choice has a chance.');
  }
  weightedChoices[weightedChoices.length - 1].weight = 100 - declaredWeight;
  const draw = randomInt(0, 1_000_000) / 10_000;
  let accumulatedWeight = 0;
  for (const choice of weightedChoices) {
    accumulatedWeight += choice.weight;
    if (draw < accumulatedWeight) return choice.value;
  }
  return weightedChoices[weightedChoices.length - 1].value;
};

const findTopLevelCharacter = (source: string, soughtCharacter: string): number => {
  let quote = '';
  let escaped = false;
  const closers: string[] = [];
  const pairs: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === quote) quote = '';
      continue;
    }
    if (character === '"' || character === '\'') quote = character;
    else if (character in pairs) closers.push(pairs[character]);
    else if (character === ')' || character === ']' || character === '}') closers.pop();
    else if (character === soughtCharacter && closers.length === 0) return index;
  }
  return -1;
};

const renderTemplateInternal = async (
  template: string,
  context: Record<string, unknown>,
  state: TemplateEvaluationState,
  depth: number,
  resolveTemplateCommand?: TemplateCommandResolver,
): Promise<string> => {
  if (template.length > MAX_TEMPLATE_LENGTH) throw new Error('Command template is too long.');
  let result = '';
  for (let index = 0; index < template.length; index += 1) {
    if (template[index] !== '{') {
      result += template[index];
      continue;
    }
    const closingIndex = findClosingDelimiter(template, index, '{', '}');
    const expression = template.slice(index + 1, closingIndex);
    if (state.rehearsal && !isKnownExpression(expression)) state.rehearsal.unknown(expression);
    const value = await evaluateCommandExpression(
      expression,
      context,
      state,
      depth + 1,
      resolveTemplateCommand,
    );
    if (value !== undefined && value !== null) {
      result += Array.isArray(value) ? value.join(', ') : String(value);
    }
    index = closingIndex;
  }
  return result;
};

const evaluateTemplateValue = async (
  template: string,
  context: Record<string, unknown>,
  resolveTemplateCommand?: TemplateCommandResolver,
): Promise<unknown> => {
  const exactExpression = template.match(/^\{([\s\S]*)\}$/);
  const state: TemplateEvaluationState = { operations: 0 };
  if (exactExpression && findClosingDelimiter(template, 0, '{', '}') === template.length - 1) {
    return evaluateCommandExpression(exactExpression[1], context, state, 0, resolveTemplateCommand);
  }
  return renderTemplateInternal(template, context, state, 0, resolveTemplateCommand);
};

const toChatResponse = (rendered: string): string => {
  const text = sanitizeText(rendered).replace(/@{2,}/g, '@');
  const characters = [...text];
  return characters.length > MAX_CHAT_RESPONSE_LENGTH
    ? `${characters.slice(0, MAX_CHAT_RESPONSE_LENGTH - 3).join('')}...`
    : text;
};

const renderTemplate = async (
  template: string,
  context: Record<string, unknown>,
  resolveTemplateCommand?: TemplateCommandResolver,
  output?: CommandSideOutput,
): Promise<string> => toChatResponse(
  await renderTemplateInternal(template, context, { operations: 0, output }, 0, resolveTemplateCommand),
);

const replaceUrlTemplates = async (
  value: string,
  context: Record<string, unknown>,
  resolveTemplateCommand?: TemplateCommandResolver,
): Promise<string> => {
  const output: string[] = [];
  let textStart = 0;
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] !== '{') continue;
    output.push(value.slice(textStart, index));
    const closingIndex = findClosingDelimiter(value, index, '{', '}');
    const expression = value.slice(index, closingIndex + 1);
    const resolved = await evaluateTemplateValue(expression, context, resolveTemplateCommand);
    if (resolved === undefined || resolved === null) {
      throw new Error('Endpoint URL placeholders must resolve to a value.');
    }
    if (typeof resolved === 'object') {
      throw new Error('Endpoint URL placeholders must resolve to scalar values.');
    }
    output.push(encodeURIComponent(String(resolved).trim()));
    textStart = closingIndex + 1;
    index = closingIndex;
  }
  output.push(value.slice(textStart));
  return output.join('');
};

const replaceHeaderTemplates = async (
  value: string,
  context: Record<string, unknown>,
  resolveTemplateCommand?: TemplateCommandResolver,
): Promise<string> => sanitizeText(
  await renderTemplateInternal(value, context, { operations: 0 }, 0, resolveTemplateCommand),
);

const replaceBodyTemplates = async (
  value: unknown,
  credentials: Record<string, string>,
  argumentsByName: ChatCommandArguments,
  optionalArguments: Set<string>,
  resolveCommandReference: ChatCommandReferenceResolver | undefined,
  defaultBodyValues: Record<string, string | string[]> | undefined,
  runtimeContext: Record<string, unknown>,
  resolveDefaultBodyValues: ((lookupValue: string) => Promise<Record<string, string | string[]> | undefined>) | undefined,
  resolvedBodyDefaults: Record<string, string | string[]>,
  resolveTemplateCommand?: TemplateCommandResolver,
  fieldPath = '',
): Promise<unknown> => {
  if (Array.isArray(value)) {
    const items = await Promise.all(value.map((item) => replaceBodyTemplates(
      item,
      credentials,
      argumentsByName,
      optionalArguments,
      resolveCommandReference,
      defaultBodyValues,
      runtimeContext,
      resolveDefaultBodyValues,
      resolvedBodyDefaults,
      resolveTemplateCommand,
      fieldPath,
    )));
    if (items.some((item) => item === undefined)) {
      throw new Error('Optional endpoint arguments cannot be used as array items.');
    }
    return items;
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const entries: Array<[string, unknown]> = [];
    for (const [key, child] of Object.entries(record)) {
      const path = fieldPath ? `${fieldPath}.${key}` : key;
      const defaultValue = fieldPath === ''
        ? resolvedBodyDefaults[key.toLowerCase()] ?? defaultBodyValues?.[key.toLowerCase()]
        : undefined;
      const hasExplicitArgument = argumentsByName[key.toLowerCase()] !== undefined;
      const useDefault = defaultValue !== undefined
        && !hasExplicitArgument;
      const bodyValue = useDefault ? defaultValue : child;
      const resolvedChild = await replaceBodyTemplates(
        bodyValue,
        credentials,
        argumentsByName,
        optionalArguments,
        resolveCommandReference,
        defaultBodyValues,
        runtimeContext,
        resolveDefaultBodyValues,
        resolvedBodyDefaults,
        resolveTemplateCommand,
        path,
      );
      entries.push([key, resolvedChild]);
      if (fieldPath === '' && typeof resolvedChild === 'string' && resolveDefaultBodyValues) {
        Object.assign(resolvedBodyDefaults, await resolveDefaultBodyValues(resolvedChild));
      }
    }
    return Object.fromEntries(entries.filter(([, child]) => child !== undefined));
  }
  if (typeof value !== 'string') {
    return value;
  }

  const bodyContext = {
    ...runtimeContext,
    ...credentials,
    ...argumentsByName,
    ENDPOINT_ARGUMENT: argumentsByName,
  };
  const aliasReference = parseAliasReference(value);
  if (aliasReference?.rawArguments === undefined && aliasReference) {
    if (!resolveCommandReference) throw new Error('Endpoint command references are not available in this context.');
    const isArgumentForwarding = aliasReference.argumentsByName === undefined;
    let childArguments: ChatCommandArguments = argumentsByName;
    if (aliasReference.argumentsByName) {
      const resolvedEntries: Array<[string, string | string[]]> = [];
      for (const [name, template] of Object.entries(aliasReference.argumentsByName)) {
        const exactPlaceholder = template.match(/^\{([a-z][a-z0-9_]*)\}$/i);
        const directArgument = exactPlaceholder
          ? argumentsByName[exactPlaceholder[1].toLowerCase()]
          : undefined;
        if (directArgument !== undefined) {
          resolvedEntries.push([name, directArgument]);
          continue;
        }
        if (exactPlaceholder && !getChatCommandVariableDefinition(exactPlaceholder[1]) && !RESERVED_TEMPLATE_VARIABLES.has(exactPlaceholder[1].toUpperCase())) {
          const runtimeValue = resolveTemplateVariable(exactPlaceholder[1], bodyContext);
          if (runtimeValue === undefined) {
            throw new Error(`Missing endpoint argument "${exactPlaceholder[1].toLowerCase()}".`);
          }
        }
        const evaluated = await evaluateTemplateValue(template, bodyContext, resolveTemplateCommand);
        if (evaluated === undefined || evaluated === null || evaluated === '') {
          throw new Error(`Missing endpoint argument "${name.toLowerCase()}".`);
        }
        resolvedEntries.push([
          name,
          Array.isArray(evaluated)
            ? evaluated.map((item) => sanitizeText(String(item)))
            : sanitizeText(String(evaluated)),
        ]);
      }
      childArguments = Object.fromEntries(resolvedEntries);
    }
    const result = sanitizeText(await resolveCommandReference(
      aliasReference.alias,
      childArguments,
      isArgumentForwarding,
    ));
    if (!result) throw new Error(`Command "${aliasReference.alias}" returned an empty value.`);
    return result;
  }

  const exactPlaceholder = value.match(/^\{([A-Za-z][A-Za-z0-9_]*)\}$/);
  if (
    exactPlaceholder
    && !Object.prototype.hasOwnProperty.call(credentials, exactPlaceholder[1])
    && !RESERVED_TEMPLATE_VARIABLES.has(exactPlaceholder[1].toUpperCase())
    && argumentsByName[exactPlaceholder[1].toLowerCase()] === undefined
    && optionalArguments.has(exactPlaceholder[1].toLowerCase())
  ) return undefined;

  const resolvedValue = await evaluateTemplateValue(value, bodyContext, resolveTemplateCommand);
  if (resolvedValue === undefined || resolvedValue === null) return undefined;
  return resolvedValue;
};

const resolveResponsePath = (source: unknown, path: string): unknown => {
  let current = source;
  for (const segment of path.split('.').slice(1)) {
    if (segment === '__proto__' || segment === 'prototype' || segment === 'constructor') return undefined;
    if (!current || typeof current !== 'object') return undefined;
    if (!Object.prototype.hasOwnProperty.call(current, segment)) return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
};

const redactSecrets = (value: unknown, credentials: Record<string, string>): unknown => {
  if (typeof value === 'string') {
    return Object.values(credentials).reduce(
      (result, secret) => secret ? result.split(secret).join('[redacted]') : result,
      value,
    );
  }
  if (Array.isArray(value)) return value.map((item) => redactSecrets(item, credentials));
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !/^(?:access_token|refresh_token|client_secret|authorization|password)$/i.test(key))
        .map(([key, child]) => [key, redactSecrets(child, credentials)]),
    );
  }
  return value;
};

const MAX_WEBSOCKET_ENDPOINT_RESPONSE_LENGTH = 8 * 1024;
type EndpointTemplateRoot = 'ENDPOINT_RESPONSE' | 'ENDPOINT_ERROR';

const sanitizeEndpointTelemetryValue = (value: unknown): unknown => {
  if (typeof value === 'string') {
    return value
      .split('')
      .filter((character) => {
        const code = character.charCodeAt(0);
        return code > 0x1f && (code < 0x7f || code > 0x9f);
      })
      .join('')
      .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [redacted]');
  }
  if (Array.isArray(value)) return value.map(sanitizeEndpointTelemetryValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !/(?:token|secret|authorization|password|credential|api[_-]?key)/i.test(key))
        .map(([key, child]) => [key, sanitizeEndpointTelemetryValue(child)]),
    );
  }
  return value;
};

const setProjectedValue = (
  target: Record<string, unknown> | unknown[],
  segments: string[],
  value: unknown,
): void => {
  const [segment, ...remaining] = segments;
  if (
    !segment
    || segment === '__proto__'
    || segment === 'prototype'
    || segment === 'constructor'
  ) return;
  const isArrayIndex = /^\d+$/.test(remaining[0] || '');
  if (remaining.length === 0) {
    (target as Record<string, unknown>)[segment] = value;
    return;
  }
  const current = (target as Record<string, unknown>)[segment];
  const next = current && typeof current === 'object'
    ? current as Record<string, unknown> | unknown[]
    : isArrayIndex ? [] : {};
  (target as Record<string, unknown>)[segment] = next;
  setProjectedValue(next, remaining, value);
};

export const getChatCommandEndpointTelemetryData = async (
  template: string,
  responseData: unknown,
  root: EndpointTemplateRoot = 'ENDPOINT_RESPONSE',
): Promise<unknown> => {
  const safeData = sanitizeEndpointTelemetryValue(redactSecrets(responseData, {}));
  const serializedData = JSON.stringify(safeData);
  if (Buffer.byteLength(serializedData || '', 'utf8') <= MAX_WEBSOCKET_ENDPOINT_RESPONSE_LENGTH) {
    return safeData;
  }

  const pathPattern = new RegExp(
    `\\b${root}\\.([A-Za-z0-9_-]+(?:\\.[A-Za-z0-9_-]+)*)`,
    'g',
  );
  const paths = [...template.matchAll(pathPattern)].map((match) => match[1]);
  const selectedData: Record<string, unknown> = {};
  for (const path of new Set(paths)) {
    const value = resolveResponsePath(safeData, `${root}.${path}`);
    if (value !== undefined) setProjectedValue(selectedData, path.split('.'), value);
  }
  const selectedSize = Buffer.byteLength(JSON.stringify(selectedData), 'utf8');
  if (selectedSize <= MAX_WEBSOCKET_ENDPOINT_RESPONSE_LENGTH) return selectedData;
  return { displayed: await renderTemplate(template, { [root]: safeData }) };
};

export const renderChatCommandTemplate = (
  template: string,
  context: Record<string, unknown>,
  resolveTemplateCommand?: TemplateCommandResolver,
  output?: CommandSideOutput,
): Promise<string> => renderTemplate(template, context, resolveTemplateCommand, output);

/** Runs a template to find what is wrong with it: rejects with the first mistake. Nothing is sent or saved. */
export const rehearseChatTemplate = async (
  template: string,
  rehearsal: TemplateRehearsal,
  resolveTemplateCommand: TemplateCommandResolver,
): Promise<void> => {
  await renderTemplateInternal(template, {}, { operations: 0, output: createCommandSideOutput(), rehearsal }, 0, resolveTemplateCommand);
};

export type ChatCommandExecutionOptions = {
  resolveCommandReference?: ChatCommandReferenceResolver;
  defaultBodyValues?: ChatCommandArguments;
  defaultArgumentValues?: ChatCommandArguments;
  observeResult?: ChatCommandRequestObserver;
  runtimeContext?: Record<string, unknown>;
  resolveDefaultBodyValues?: (lookupValue: string) => Promise<ChatCommandArguments | undefined>;
  resolveTemplateCommand?: TemplateCommandResolver;
  /** The channel that runs the command: its accounts and user variables fill the request variables. */
  channel?: ChannelContext;
  /** Sends the request of the command; without it, commands with a request fail. */
  http?: HttpClient;
  output?: CommandSideOutput;
};

/**
 * Runs a command: when it has a request, the request runs first and its result is available to
 * the response as {ENDPOINT_RESPONSE} (or to the request error as {ENDPOINT_ERROR}); then the
 * response template is rendered with the command arguments and the runtime context.
 */
export const executeChatCommandDefinition = async (
  definition: ChatCommandDefinition,
  argumentInput: string | ChatCommandArguments,
  {
    resolveCommandReference,
    defaultBodyValues,
    defaultArgumentValues,
    observeResult,
    runtimeContext = {},
    resolveDefaultBodyValues,
    resolveTemplateCommand,
    channel,
    http,
    output,
  }: ChatCommandExecutionOptions = {},
): Promise<string> => {
  validateChatCommandDefinition(definition);
  const argumentNames = new Set(getChatCommandArgumentNames(definition));
  const optionalArguments = new Set(definition.optionalArguments || []);
  const parsedArguments = typeof argumentInput === 'string'
    ? parseChatCommandArguments(definition, argumentInput)
    : argumentInput;
  const argumentsByName = normalizeEndpointArguments({
    ...defaultArgumentValues,
    ...parsedArguments,
  });
  const unexpectedArgument = Object.keys(argumentsByName).find((name) => !argumentNames.has(name));
  if (unexpectedArgument) throw new Error(`Command argument "${unexpectedArgument}" is not used by the command.`);
  const responseContext = {
    ...runtimeContext,
    ...argumentsByName,
    ENDPOINT_ARGUMENT: argumentsByName,
  };

  const { request, discord } = definition;
  /** The response, and what Discord gets of it. A request that fails posts nothing. */
  const respond = async (context: Record<string, unknown>): Promise<string> => {
    if (!discord || !output) return renderTemplate(definition.response, context, resolveTemplateCommand, output);
    const mentions = protectMentions();
    const chat = createCommandSideOutput();
    const text = await renderTemplate(mentions.protect(definition.response), context, resolveTemplateCommand, chat);
    let posted = { text, delayed: chat.delayed };
    if (discord.message?.trim()) {
      const own = createCommandSideOutput();
      const rendered = await renderTemplateInternal(
        mentions.protect(discord.message), context, { operations: 0, output: own }, 0, resolveTemplateCommand,
      );
      posted = { text: sanitizeText(rendered), delayed: own.delayed };
      output.silent.push(...own.silent);
    }
    output.silent.push(...chat.silent);
    output.discord.push(...chat.discord);
    output.delayed.push(...chat.delayed.map((later) => ({ ...later, text: mentions.restore(later.text) })));
    for (const { delaySeconds, text: line } of [{ delaySeconds: 0, text: posted.text }, ...posted.delayed]) {
      const content = mentions.forDiscord(line).trim();
      if (content) output.discord.push({ channelId: discord.channelId, channelName: discord.channelName, delaySeconds, text: content });
    }
    return mentions.restore(text);
  };
  if (!request) return respond(responseContext);
  if (!http) throw new Error('Command requests are unavailable here.');

  // Arguments used by the request are required unless declared optional; response-only ones may be empty.
  for (const name of new Set(findArgumentPlaceholders([request.url, request.body]))) {
    if (!optionalArguments.has(name) && !(name in argumentsByName)) {
      throw new ChatCommandArgumentError(`Missing command argument "${name}".`);
    }
  }
  for (const name of optionalArguments) {
    if (request.url.includes(`{${name}}`) && !(name in argumentsByName)) {
      throw new Error(`Optional command argument "${name}" cannot be used in the request URL.`);
    }
  }

  const credentials = await resolveRequestVariables(request, channel);
  const requestContext = {
    ...runtimeContext,
    ...credentials,
    ...argumentsByName,
    ENDPOINT_ARGUMENT: argumentsByName,
  };
  const requestUrl = await replaceUrlTemplates(request.url, requestContext, resolveTemplateCommand);
  const requestHeaders = Object.fromEntries(
    await Promise.all(
      Object.entries(request.headers).map(async ([name, value]) => [
        name,
        await replaceHeaderTemplates(value, requestContext, resolveTemplateCommand),
      ]),
    ),
  );
  const requestBody = request.body === undefined
    ? undefined
    : trimStringValues(await replaceBodyTemplates(
      request.body,
      credentials,
      argumentsByName,
      optionalArguments,
      resolveCommandReference,
      defaultBodyValues,
      runtimeContext,
      resolveDefaultBodyValues,
      {},
      resolveTemplateCommand,
    ));
  if (
    requestBody !== undefined
    && !Object.keys(requestHeaders).some((name) => name.toLowerCase() === 'content-type')
  ) {
    requestHeaders['Content-Type'] = 'application/json';
  }

  let response: HttpResponse;
  try {
    response = await http.request({
      method: request.method,
      url: requestUrl,
      headers: requestHeaders,
      body: requestBody,
      timeoutMs: MAX_ENDPOINT_TIMEOUT_MS,
      maxBytes: MAX_ENDPOINT_RESPONSE_BYTES,
    });
  } catch (error) {
    const safeError = isHttpRequestError(error)
      ? { status: error.response?.status, data: redactSecrets(error.response?.data, credentials) }
      : { message: 'Request failed' };
    observeResult?.({ error: safeError });
    return renderTemplate(request.error, { ...responseContext, ENDPOINT_ERROR: safeError }, resolveTemplateCommand, output);
  }

  const responseData = redactSecrets(response.data, credentials);
  if (response.status < 200 || response.status >= 300) {
    const requestError = { status: response.status, data: responseData };
    observeResult?.({ error: requestError });
    return renderTemplate(request.error, { ...responseContext, ENDPOINT_ERROR: requestError }, resolveTemplateCommand, output);
  }
  observeResult?.({ response: responseData });
  return respond({ ...responseContext, ENDPOINT_RESPONSE: responseData });
};
