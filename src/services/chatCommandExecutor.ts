import axios, { AxiosResponse } from 'axios';
import { randomInt } from 'crypto';
import { isIP } from 'net';
import { COMMAND_DELIMITER } from '../configuration/chat';
import { normalizeTwitchUsername } from '../utils/twitchUsername';
import {
  assertDeclaredVariablesAreBraced,
  findChatCommandVariableReferences,
  getChatCommandVariableDefinition,
  resolveChatCommandVariables,
} from './chatCommandVariables';

export const CHAT_COMMAND_ENDPOINT_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type ChatCommandEndpointMethod = typeof CHAT_COMMAND_ENDPOINT_METHODS[number];
export type ChatCommandEndpoint = {
  method: ChatCommandEndpointMethod;
  url: string;
  headers: Record<string, string>;
  body?: unknown;
  optionalArguments?: string[];
  argumentSeparator?: string;
  response: string;
  error: string;
};
export type ChatCommandEndpointArguments = Record<string, string | string[]>;
export type ChatCommandEndpointResult = {
  response?: unknown;
  error?: unknown;
};
export type ChatCommandEndpointObserver = (result: ChatCommandEndpointResult) => void;
export type ChatCommandReferenceResolver = (
  alias: string,
  argumentsByName: ChatCommandEndpointArguments,
  forwardAllArguments?: boolean,
) => Promise<string>;
export type TemplateCommandResolver = (
  alias: string,
  rawArguments: string,
  renderValue: (template: string) => Promise<string>,
) => Promise<unknown>;

export const splitTopLevelCommandSections = (value: string): string[] => {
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
    } else if (character === COMMAND_DELIMITER && depth === 0) {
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
const MAX_TEMPLATE_DEPTH = 10;
const MAX_TEMPLATE_OPERATIONS = 200;
const DEFAULT_ENDPOINT_ERROR = 'Ocurrió un error al ejecutar el endpoint.';
const RESERVED_TEMPLATE_VARIABLES = new Set([
  'USER',
  'VALUE',
  'ENDPOINT_RESPONSE',
  'ENDPOINT_ERROR',
  'ENDPOINT_ARGUMENT',
  'LIST',
  'TIMESTAMP',
]);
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
      throw new Error('Use {command=(!alias ...)} for endpoint command references.');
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
      || /^\{(?:math|random|if|join|separator|split|truncate|sortlist|username)\s*=/i.test(value)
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
    const sanitizedValue = sanitizeText(rawValue);
    const variableReference = findChatCommandVariableReferences(sanitizedValue)[0];
    const definition = variableReference
      ? getChatCommandVariableDefinition(variableReference)
      : undefined;
    const value = name.toLowerCase() === 'authorization'
      && definition?.authorizationScheme === 'Bearer'
      && sanitizedValue === `{${variableReference}}`
      ? `${definition.authorizationScheme} ${sanitizedValue}`
      : sanitizedValue;
    normalizedHeaders[name] = value;
  }
  return normalizedHeaders;
};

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
  const hostname = endpointUrl.hostname.toLowerCase();
  if (
    endpointUrl.protocol !== 'https:'
    || endpointUrl.username
    || endpointUrl.password
    || endpointUrl.hash
    || isIP(hostname)
    || hostname === 'localhost'
    || hostname.endsWith('.localhost')
    || hostname.endsWith('.local')
    || hostname.endsWith('.internal')
  ) {
    throw new Error('Endpoints only support public HTTPS URLs.');
  }
};

const getEndpointArgumentNames = (endpoint: ChatCommandEndpoint): Set<string> => new Set(
  [...JSON.stringify({
    url: endpoint.url,
    body: endpoint.body,
    response: endpoint.response,
    error: endpoint.error,
  }).matchAll(/\{([a-z][a-z0-9_]*)\}/gi)]
    .filter((match) => !getChatCommandVariableDefinition(match[1]))
    .filter((match) => !RESERVED_TEMPLATE_VARIABLES.has(match[1]))
    .map((match) => match[1].toLowerCase()),
);

// A single space is allowed: positional values are then split on any run of whitespace.
const isValidArgumentSeparator = (value: unknown): value is string => (
  typeof value === 'string'
  && value.length === 1
  && (value === ' ' || !/[A-Za-z0-9\s]/.test(value))
  && ![',', '=', '{', '}', '[', ']', '"', '\'', '\\'].includes(value)
);

export const validateChatCommandEndpoint = (endpoint: ChatCommandEndpoint): void => {
  if (
    !endpoint
    || typeof endpoint !== 'object'
    || typeof endpoint.url !== 'string'
    || endpoint.url.length > 2_048
    || !endpoint.headers
    || typeof endpoint.headers !== 'object'
    || Array.isArray(endpoint.headers)
    || typeof endpoint.response !== 'string'
    || typeof endpoint.error !== 'string'
  ) {
    throw new Error('Endpoint definition is incomplete.');
  }
  if (!CHAT_COMMAND_ENDPOINT_METHODS.includes(endpoint.method)) {
    throw new Error('Endpoint method must be GET, POST, PUT, PATCH, or DELETE.');
  }
  if (
    endpoint.optionalArguments !== undefined
    && (
      !Array.isArray(endpoint.optionalArguments)
      || endpoint.optionalArguments.some((name) => (
        typeof name !== 'string' || !/^[a-z][a-z0-9_]*$/i.test(name)
      ))
      || new Set(endpoint.optionalArguments.map((name) => name.toLowerCase())).size !== endpoint.optionalArguments.length
    )
  ) {
    throw new Error('Endpoint optional arguments must be unique argument names.');
  }
  if (
    endpoint.argumentSeparator !== undefined
    && !isValidArgumentSeparator(endpoint.argumentSeparator)
  ) {
    throw new Error('Endpoint argument separator must be one punctuation character.');
  }
  const argumentNames = getEndpointArgumentNames(endpoint);
  if (
    endpoint.argumentSeparator !== undefined
    && argumentNames.size < 2
  ) {
    throw new Error('Endpoint argument separators require at least two positional arguments.');
  }
  validateEndpointUrl(endpoint.url);
  const requestDefinition = JSON.stringify({
    url: endpoint.url,
    headers: endpoint.headers,
    body: endpoint.body,
  });
  assertDeclaredVariablesAreBraced(requestDefinition);
  if (
    !endpoint.response.trim()
    || !endpoint.error.trim()
    || endpoint.response.length > 1_000
    || endpoint.error.length > 1_000
  ) {
    throw new Error('Endpoint requires response and error templates.');
  }
  for (const [name, value] of Object.entries(endpoint.headers)) {
    if (
      !/^[a-z0-9-]+$/i.test(name)
      || DISALLOWED_HEADER_NAMES.has(name.toLowerCase())
      || typeof value !== 'string'
      || /[\r\n]/.test(value)
      || value.length > 4_096
    ) {
      throw new Error(`Endpoint header "${name}" is not allowed.`);
    }
    assertDeclaredVariablesAreBraced(value);
    if (name.toLowerCase() === 'authorization') {
      const references = findChatCommandVariableReferences(value);
      if (!references.some((reference) => getChatCommandVariableDefinition(reference)?.sensitive)) {
        throw new Error('Endpoint Authorization must use a declared sensitive variable.');
      }
    }
  }
  if (
    endpoint.body !== undefined
    && JSON.stringify(endpoint.body).length > MAX_ENDPOINT_RESPONSE_BYTES
  ) {
    throw new Error('Endpoint request body is too large.');
  }
  if (findChatCommandVariableReferences(JSON.stringify(endpoint.body || {})).some(
    (name) => getChatCommandVariableDefinition(name)?.sensitive,
  )) {
    throw new Error('Sensitive variables cannot be placed in endpoint request bodies.');
  }
  const validateCommandReferences = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(validateCommandReferences);
      return;
    }
    if (typeof value === 'string') {
      if (/^\{\s*command\s*=/i.test(value.trim()) && !parseAliasReference(value)) {
        throw new Error('Use {command=(!alias ...)} for endpoint command references.');
      }
      return;
    }
    if (!value || typeof value !== 'object') return;
    const record = value as Record<string, unknown>;
    if ('$command' in record || '$subcommand' in record) {
      throw new Error('Use {command=(!alias ...)} for endpoint command references.');
    }
    Object.values(record).forEach(validateCommandReferences);
  };
  validateCommandReferences(endpoint.body);
};

export const parseEndpointDirective = (value: string): ChatCommandEndpoint => {
  const directive = value.trim();
  const match = directive.match(/^url=\(\s*([\s\S]*)\s*\)$/i);
  if (!match) throw new Error('Endpoint commands must declare their request with url=(...).');

  const positional = match[1].trim().match(
    /^(https:\/\/\S+)\s+(GET|POST|PUT|PATCH|DELETE)(?:\s+([\s\S]*))?$/i,
  );
  if (!positional) {
    throw new Error('Endpoint commands must start with an HTTPS URL followed by a method.');
  }
  const [, endpointUrl, method, attributeSource = ''] = positional;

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
  if (unknownAttribute) throw new Error(`Endpoint attribute "${unknownAttribute}" is not supported.`);

  if (!attributes.response) throw new Error('Endpoint commands require a response template.');

  const parsedHeaders = attributes.headers ? parseDirectiveObject(attributes.headers, 'headers') : {};
  const headers = normalizeEndpointHeaders(parsedHeaders);
  let body: Record<string, unknown> | undefined;
  if (attributes.body) body = parseDirectiveObject(attributes.body, 'body');
  const endpoint: ChatCommandEndpoint = {
    method: method.toUpperCase() as ChatCommandEndpointMethod,
    url: endpointUrl,
    headers,
    ...(body ? { body } : {}),
    ...(attributes.optional
      ? { optionalArguments: attributes.optional.split(',').map((name) => name.trim().toLowerCase()) }
      : {}),
    ...(attributes.separator ? { argumentSeparator: sanitizeText(attributes.separator) } : {}),
    response: sanitizeText(attributes.response),
    error: attributes.error ? sanitizeText(attributes.error) : DEFAULT_ENDPOINT_ERROR,
  };
  validateChatCommandEndpoint(endpoint);
  return endpoint;
};

export const parseStoredChatCommandEndpoint = (value: string): ChatCommandEndpoint => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error('Stored endpoint command contains invalid JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Stored endpoint command must be an object.');
  }
  const candidate = parsed as Partial<ChatCommandEndpoint>;
  if (
    typeof candidate.method !== 'string'
    || !CHAT_COMMAND_ENDPOINT_METHODS.includes(candidate.method as ChatCommandEndpointMethod)
    || typeof candidate.url !== 'string'
    || !candidate.headers
    || typeof candidate.headers !== 'object'
    || Array.isArray(candidate.headers)
    || typeof candidate.response !== 'string'
    || typeof candidate.error !== 'string'
    || (candidate.optionalArguments !== undefined && (
      !Array.isArray(candidate.optionalArguments)
      || candidate.optionalArguments.some((name) => typeof name !== 'string')
    ))
    || (candidate.body !== undefined && (!candidate.body || typeof candidate.body !== 'object' || Array.isArray(candidate.body)))
  ) {
    throw new Error('Stored endpoint command is incomplete.');
  }
  const endpoint = candidate as ChatCommandEndpoint;
  if (Object.values(endpoint.headers).some((header) => typeof header !== 'string')) {
    throw new Error('Stored endpoint command has an invalid header.');
  }
  validateChatCommandEndpoint(endpoint);
  return endpoint;
};

export const parseChatCommandEndpointValue = (value: string): ChatCommandEndpoint | undefined => {
  const trimmed = value.trim();
  if (/^url\s*=/i.test(trimmed)) return parseEndpointDirective(trimmed);

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return undefined;
  }
  if (
    parsed
    && typeof parsed === 'object'
    && !Array.isArray(parsed)
    && ('url' in parsed || 'method' in parsed)
  ) {
    return parseStoredChatCommandEndpoint(trimmed);
  }
  return undefined;
};

/**
 * Text command definition. Plain text commands are stored as a string; a text command that needs
 * an argument separator or optional arguments is stored as this object (without url/method).
 */
export type ChatCommandText = {
  response: string;
  argumentSeparator?: string;
  optionalArguments?: string[];
};

export const validateChatCommandText = (text: ChatCommandText): void => {
  if (typeof text.response !== 'string' || !text.response.trim()) {
    throw new Error('Text commands require a non-empty response.');
  }
  if (text.response.length > MAX_TEMPLATE_LENGTH) throw new Error('Command template is too long.');
  if (text.argumentSeparator !== undefined && !isValidArgumentSeparator(text.argumentSeparator)) {
    throw new Error('Text command argument separator must be a single space or symbol.');
  }
  if (text.optionalArguments !== undefined && (
    !Array.isArray(text.optionalArguments)
    || text.optionalArguments.some((name) => typeof name !== 'string' || !/^[a-z][a-z0-9_]*$/.test(name))
  )) {
    throw new Error('Text command optional arguments must be lowercase argument names.');
  }
};

/** Returns the structured text definition stored as JSON, or undefined for plain text and endpoints. */
export const parseChatCommandTextValue = (value: string): ChatCommandText | undefined => {
  const trimmed = value.trim();
  if (!trimmed.startsWith('{')) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return undefined;
  }
  if (
    !parsed
    || typeof parsed !== 'object'
    || Array.isArray(parsed)
    || 'url' in parsed
    || 'method' in parsed
    || typeof (parsed as ChatCommandText).response !== 'string'
  ) return undefined;
  const candidate = parsed as ChatCommandText;
  const text: ChatCommandText = {
    response: candidate.response,
    ...(candidate.argumentSeparator !== undefined ? { argumentSeparator: candidate.argumentSeparator } : {}),
    ...(candidate.optionalArguments !== undefined ? { optionalArguments: candidate.optionalArguments } : {}),
  };
  validateChatCommandText(text);
  return text;
};

/** The response template of a text command, whether it is stored as plain text or as an object. */
export const getChatCommandTextResponse = (value: string): string => (
  parseChatCommandTextValue(value)?.response ?? value
);

/**
 * Argument names of a text command, in order of appearance: lowercase {nombre} placeholders that
 * are not configured variables. Uppercase placeholders stay reserved for runtime context values.
 */
export const getChatCommandTextArgumentNames = (value: string): string[] => [...new Set(
  [...getChatCommandTextResponse(value).matchAll(/\{([a-z][a-z0-9_]*)\}/g)]
    .map((match) => match[1])
    .filter((name) => !getChatCommandVariableDefinition(name)),
)];

/** Required arguments in order; optional ones can only be set with name=value. */
export const getChatCommandTextPositionalArgumentNames = (value: string): string[] => {
  const optional = new Set(parseChatCommandTextValue(value)?.optionalArguments || []);
  return getChatCommandTextArgumentNames(value).filter((name) => !optional.has(name));
};

/** Parses the input of a text command with the same rules as endpoint arguments. */
export const parseChatCommandTextArguments = (
  value: string,
  input: string,
): Record<string, string | string[]> => {
  const positional = getChatCommandTextPositionalArgumentNames(value);
  if (getChatCommandTextArgumentNames(value).length === 0) return {};
  return parseEndpointArguments(
    input,
    positional[0],
    positional,
    parseChatCommandTextValue(value)?.argumentSeparator,
  );
};

export const parseEndpointArguments = (
  value: string,
  positionalArgumentName?: string,
  positionalArgumentNames?: string[],
  argumentSeparator?: string,
): Record<string, string | string[]> => {
  const argumentsByName: Record<string, string | string[]> = {};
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
      throw new Error('Endpoint received too many positional arguments.');
    }
    for (const [index, rawValue] of positionalValues.entries()) {
      const sanitizedValue = sanitizeText(rawValue);
      if (!sanitizedValue) continue;
      if (sanitizedValue.length > MAX_ARGUMENT_LENGTH) {
        throw new Error('Endpoint argument is too long.');
      }
      argumentsByName[positionalArgumentNames[index].toLowerCase()] = sanitizedValue;
    }
    return argumentsByName;
  }

  for (const [index, section] of sections.entries()) {
    const part = section.trim();
    const match = part.match(/^([a-z][a-z0-9_]*)\s*=\s*(.*)$/i);
    if (!match && (index !== 0 || !positionalArgumentName)) {
      throw new Error('Endpoint arguments must use name=value and / separators.');
    }
    const name = match ? match[1].toLowerCase() : positionalArgumentName!.toLowerCase();
    if (name in argumentsByName) throw new Error(`Endpoint argument "${name}" is duplicated.`);
    const rawInput = (match ? match[2] : part).trim();
    const quotedValue = rawInput.match(/^(['"])([\s\S]*)\1$/);
    const isQuoted = !!quotedValue;
    const rawValue = sanitizeText(quotedValue ? quotedValue[2].replace(/\\(['"])/g, '$1') : rawInput);
    if (!rawValue || rawValue.length > MAX_ARGUMENT_LENGTH) {
      throw new Error(`Endpoint argument "${name}" is empty or too long.`);
    }
    argumentsByName[name] = !isQuoted && rawValue.includes(',')
      ? rawValue.split(',').map((item) => sanitizeText(item))
      : rawValue;
    const parsed = argumentsByName[name];
    if (Array.isArray(parsed) && parsed.some((item) => !item)) {
      throw new Error(`Endpoint argument "${name}" contains an empty array item.`);
    }
  }
  return argumentsByName;
};

const resolveRequestVariables = async (endpoint: ChatCommandEndpoint): Promise<Record<string, string>> => {
  const serializedEndpoint = JSON.stringify({
    url: endpoint.url,
    headers: endpoint.headers,
    body: endpoint.body,
  });
  return resolveChatCommandVariables(findChatCommandVariableReferences(serializedEndpoint));
};

export const getChatCommandEndpointArgumentNames = getEndpointArgumentNames;

export const getChatCommandEndpointPositionalArgumentNames = (
  endpoint: ChatCommandEndpoint,
): string[] => {
  const optionalArguments = new Set((endpoint.optionalArguments || []).map((name) => name.toLowerCase()));
  return [...getChatCommandEndpointArgumentNames(endpoint)]
    .filter((name) => !optionalArguments.has(name));
};

export const getChatCommandEndpointDefaultValues = (
  endpoint: ChatCommandEndpoint,
  targetField: string,
  values: Array<string | string[]>,
): Record<string, string | string[]> => {
  const body = endpoint.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error('Los valores predeterminados requieren un body de endpoint.');
  }
  const bodyRecord = body as Record<string, unknown>;
  const bodyFields = Object.keys(bodyRecord);
  const normalizedTarget = targetField.toLowerCase();
  const directTargetIndex = bodyFields.findIndex((field) => field.toLowerCase() === normalizedTarget);
  if (directTargetIndex < 0) throw new Error(`El campo "${targetField}" no existe en el body del endpoint.`);
  if (values.length > bodyFields.length - directTargetIndex) {
    throw new Error('Hay más valores predeterminados que campos disponibles desde el campo indicado.');
  }

  return Object.fromEntries(values.map((rawValue, index) => {
    const bodyField = bodyFields[directTargetIndex + index];
    const field = bodyField.toLowerCase();
    const rawValues = Array.isArray(rawValue) ? rawValue : [rawValue];
    if (rawValues.some((item) => typeof item !== 'string' || !sanitizeText(item))) {
      throw new Error(`El valor predeterminado para "${field}" está vacío o no es válido.`);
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
  const match = commandBody.match(/^(![a-z0-9]+)(?:\s+([\s\S]+))?$/i);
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
  argumentsByName: ChatCommandEndpointArguments,
): ChatCommandEndpointArguments => Object.fromEntries(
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

type TemplateEvaluationState = {
  operations: number;
};

const consumeTemplateOperation = (state: TemplateEvaluationState, depth: number): void => {
  state.operations += 1;
  if (state.operations > MAX_TEMPLATE_OPERATIONS || depth > MAX_TEMPLATE_DEPTH) {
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

const findComparison = (source: string): { index: number; operator: string } | undefined => {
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

  const functionPrefixMatch = expression.match(
    /^(math|random|if|join|separator|split|truncate|sortlist|username|command)\s*=\s*\(/i,
  );
  if (
    functionPrefixMatch
    && findClosingDelimiter(expression, functionPrefixMatch[0].length - 1, '(', ')') === expression.length - 1
  ) {
    const normalizedFunctionName = functionPrefixMatch[1].toLowerCase();
    const body = expression.slice(functionPrefixMatch[0].length, -1);
    if (normalizedFunctionName === 'command') {
      if (!resolveTemplateCommand) {
        throw new Error('Command references are not available in this context.');
      }
      const match = body.trim().match(/^!([a-z0-9]+)(?:\s+([\s\S]*))?$/i);
      if (!match) {
        throw new Error('Command references must use {command=(!alias ...)} syntax.');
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
      );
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
      return String(value ?? '').split(separator);
    }
    if (normalizedFunctionName === 'sortlist') {
      const parameters = splitTopLevelValues(body);
      if (parameters.length < 4 || parameters.length > 6) {
        throw new Error('sortlist requires values, sort property, separator, direction, optional text or number type, and optional numbered flag.');
      }
      // A list field that no element has yet (for example, an empty list) resolves to "": treat it as no values.
      const asValues = (value: unknown): unknown => (value === '' || value === undefined ? [] : value);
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

  if (/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(expression)) {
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
      const item = findByKey(resolveTemplateVariable(findMatch[1], context), key);
      return resolvePathSegments(item, rest.split('.').filter(Boolean)) ?? '';
    }
  }
  return renderTemplateInternal(expression, context, state, depth + 1, resolveTemplateCommand);
};

const parseNumberExpressionValue = async (
  source: string,
  context: Record<string, unknown>,
  state: TemplateEvaluationState,
  depth: number,
  resolveTemplateCommand?: TemplateCommandResolver,
): Promise<number> => {
  const value = await evaluateCommandExpression(source, context, state, depth + 1, resolveTemplateCommand);
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error('Math and random expressions require finite numeric values.');
  }
  return value;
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

const evaluateIfExpression = async (
  source: string,
  context: Record<string, unknown>,
  state: TemplateEvaluationState,
  depth: number,
  resolveTemplateCommand?: TemplateCommandResolver,
): Promise<unknown> => {
  const sections = splitTopLevelCommandSections(source);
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
  let order: number;
  const leftMissing = left === undefined || left === null || left === 'void';
  const rightMissing = right === undefined || right === null || right === 'void';
  const leftBoolean = parseBooleanComparable(left);
  const rightBoolean = parseBooleanComparable(right);
  if (leftMissing || rightMissing) {
    order = leftMissing === rightMissing ? 0 : leftMissing ? -1 : 1;
  } else if (typeof left === 'number' && typeof right === 'number') {
    order = left === right ? 0 : left < right ? -1 : 1;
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
  return evaluateCommandExpression(
    sections[isMatch ? 1 : 2],
    context,
    state,
    depth + 1,
    resolveTemplateCommand,
  );
};

const evaluateRandomExpression = async (
  source: string,
  context: Record<string, unknown>,
  state: TemplateEvaluationState,
  depth: number,
  resolveTemplateCommand?: TemplateCommandResolver,
): Promise<unknown> => {
  const choices = splitTopLevelValues(source);
  if (choices.length === 2 && choices.every((choice) => findTopLevelAssignment(choice) < 0)) {
    const min = await parseNumberExpressionValue(choices[0], context, state, depth + 1, resolveTemplateCommand);
    const max = await parseNumberExpressionValue(choices[1], context, state, depth + 1, resolveTemplateCommand);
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
  if (choices.length < 2 || choices.length > 20) {
    throw new Error('Weighted random requires between two and twenty choices.');
  }

  const weightedChoices: Array<{ value: unknown; weight: number }> = [];
  for (const [index, choice] of choices.entries()) {
    const colon = findTopLevelCharacter(choice, ':');
    if (index === choices.length - 1) {
      if (colon >= 0) throw new Error('The final weighted random choice receives the remaining probability.');
      weightedChoices.push({
        value: await evaluateCommandExpression(choice, context, state, depth + 1, resolveTemplateCommand),
        weight: 0,
      });
      continue;
    }
    if (colon < 0) throw new Error('Each weighted random choice except the last requires value:probability.');
    const value = await evaluateCommandExpression(choice.slice(0, colon), context, state, depth + 1, resolveTemplateCommand);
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

const renderTemplate = async (
  template: string,
  context: Record<string, unknown>,
  resolveTemplateCommand?: TemplateCommandResolver,
): Promise<string> => {
  const rendered = sanitizeText(
    await renderTemplateInternal(template, context, { operations: 0 }, 0, resolveTemplateCommand),
  )
    .replace(/@{2,}/g, '@');
  const characters = [...rendered];
  return characters.length > MAX_CHAT_RESPONSE_LENGTH
    ? `${characters.slice(0, MAX_CHAT_RESPONSE_LENGTH - 3).join('')}...`
    : rendered;
};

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
  argumentsByName: ChatCommandEndpointArguments,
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
    let childArguments: ChatCommandEndpointArguments = argumentsByName;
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

export const renderChatCommandEndpointTemplate = (
  template: string,
  context: Record<string, unknown>,
  resolveTemplateCommand?: TemplateCommandResolver,
): Promise<string> => renderTemplate(template, context, resolveTemplateCommand);

export const executeChatCommandEndpoint = async (
  endpoint: ChatCommandEndpoint,
  argumentInput: string | ChatCommandEndpointArguments,
  resolveCommandReference?: ChatCommandReferenceResolver,
  defaultBodyValues?: Record<string, string | string[]>,
  defaultArgumentValues?: Record<string, string | string[]>,
  observeResult?: ChatCommandEndpointObserver,
  runtimeContext: Record<string, unknown> = {},
  resolveDefaultBodyValues?: (lookupValue: string) => Promise<Record<string, string | string[]> | undefined>,
  resolveTemplateCommand?: TemplateCommandResolver,
): Promise<string> => {
  validateChatCommandEndpoint(endpoint);
  const allowedArguments = getChatCommandEndpointArgumentNames(endpoint);
  const optionalArguments = new Set((endpoint.optionalArguments || []).map((name) => name.toLowerCase()));
  const positionalArgumentNames = getChatCommandEndpointPositionalArgumentNames(endpoint);
  const positionalArgumentName = positionalArgumentNames[0];
  const parsedArguments = typeof argumentInput === 'string'
    ? parseEndpointArguments(
      argumentInput,
      positionalArgumentName,
      positionalArgumentNames,
      endpoint.argumentSeparator,
    )
    : argumentInput;
  const argumentsByName = normalizeEndpointArguments({
    ...defaultArgumentValues,
    ...parsedArguments,
  });
  const unexpectedArgument = Object.keys(argumentsByName).find((name) => !allowedArguments.has(name));
  if (unexpectedArgument) throw new Error(`Endpoint argument "${unexpectedArgument}" is not used by the command.`);
  for (const name of allowedArguments) {
    if (
      !getChatCommandVariableDefinition(name)
      && !optionalArguments.has(name)
      && !(name in argumentsByName)
    ) {
      throw new Error(`Missing endpoint argument "${name}".`);
    }
  }
  for (const name of optionalArguments) {
    if (allowedArguments.has(name) && endpoint.url.includes(`{${name}}`) && !(name in argumentsByName)) {
      throw new Error(`Optional endpoint argument "${name}" cannot be used in the URL.`);
    }
  }

  const credentials = await resolveRequestVariables(endpoint);
  const templateContext = {
    ...runtimeContext,
    ...credentials,
    ...argumentsByName,
    ENDPOINT_ARGUMENT: argumentsByName,
  };
  const requestUrl = await replaceUrlTemplates(endpoint.url, templateContext, resolveTemplateCommand);
  const requestHeaders = Object.fromEntries(
    await Promise.all(
      Object.entries(endpoint.headers).map(async ([name, value]) => [
        name,
        await replaceHeaderTemplates(value, templateContext, resolveTemplateCommand),
      ]),
    ),
  );
  const requestBody = endpoint.body === undefined
    ? undefined
    : trimStringValues(await replaceBodyTemplates(
      endpoint.body,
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

  let response: AxiosResponse<unknown>;
  try {
    response = await axios.request<unknown>({
      method: endpoint.method,
      url: requestUrl,
      headers: requestHeaders,
      data: requestBody,
      timeout: MAX_ENDPOINT_TIMEOUT_MS,
      maxRedirects: 0,
      maxContentLength: MAX_ENDPOINT_RESPONSE_BYTES,
      maxBodyLength: MAX_ENDPOINT_RESPONSE_BYTES,
      validateStatus: () => true,
    });
  } catch (error) {
    const safeError = axios.isAxiosError(error)
      ? { status: error.response?.status, data: redactSecrets(error.response?.data, credentials) }
      : { message: 'Request failed' };
    observeResult?.({ error: safeError });
    return renderTemplate(endpoint.error, {
      ...runtimeContext,
      ENDPOINT_ERROR: safeError,
      ENDPOINT_ARGUMENT: argumentsByName,
    }, resolveTemplateCommand);
  }

  const responseData = redactSecrets(response.data, credentials);
  if (response.status < 200 || response.status >= 300) {
    const endpointError = { status: response.status, data: responseData };
    observeResult?.({ error: endpointError });
    return renderTemplate(endpoint.error, {
      ...runtimeContext,
      ENDPOINT_ERROR: endpointError,
      ENDPOINT_ARGUMENT: argumentsByName,
    }, resolveTemplateCommand);
  }
  observeResult?.({ response: responseData });
  return renderTemplate(endpoint.response, {
    ...runtimeContext,
    ENDPOINT_RESPONSE: responseData,
    ENDPOINT_ARGUMENT: argumentsByName,
  }, resolveTemplateCommand);
};
