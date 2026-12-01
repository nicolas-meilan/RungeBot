import axios, { AxiosResponse } from 'axios';
import { isIP } from 'net';
import { getBotTokens, getBroadcastTokens } from './twitch/auth';
import { COMMAND_DELIMITER } from '../configuration/chat';
import { sanitizeTags, sanitizeTitle } from './twitch/channel';

export const CHAT_COMMAND_ENDPOINT_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
export type ChatCommandEndpointMethod = typeof CHAT_COMMAND_ENDPOINT_METHODS[number];
export type ChatCommandEndpoint = {
  method: ChatCommandEndpointMethod;
  url: string;
  headers: Record<string, string>;
  body?: unknown;
  optionalArguments?: string[];
  response: string;
  error: string;
};
export type ChatCommandEndpointArguments = Record<string, string | string[]>;
export type ChatCommandReferenceKind = 'alias' | 'command' | 'subcommand';
export type ChatCommandReferenceResolver = (
  alias: string,
  argumentsByName: ChatCommandEndpointArguments,
  referenceKind: ChatCommandReferenceKind,
  forwardAllArguments?: boolean,
) => Promise<string>;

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

const parseJsonObject = (value: string, field: string): Record<string, unknown> => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error(`urlfetch ${field} must contain valid JSON.`);
  };
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`urlfetch ${field} must be a JSON object.`);
  }
  return parsed as Record<string, unknown>;
};

const readAttributeValue = (source: string, start: number): { value: string; next: number } => {
  const quote = source[start];
  if (quote !== '"' && quote !== '\'') {
    let end = start;
    while (end < source.length && !/\s/.test(source[end])) end += 1;
    return { value: source.slice(start, end), next: end };
  }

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
  throw new Error('urlfetch contains an unterminated quoted value.');
};

const parseAttributes = (source: string): Record<string, string> => {
  const attributes: Record<string, string> = {};
  let index = 0;
  while (index < source.length) {
    while (/\s/.test(source[index] || '')) index += 1;
    if (index >= source.length) break;

    const keyMatch = source.slice(index).match(/^([a-z][a-z0-9_]*)=/i);
    if (!keyMatch) throw new Error('urlfetch attributes must use key=value syntax.');
    const key = keyMatch[1].toLowerCase();
    if (key in attributes) throw new Error(`urlfetch attribute "${key}" is duplicated.`);
    index += keyMatch[0].length;
    const parsedValue = readAttributeValue(source, index);
    attributes[key] = parsedValue.value;
    index = parsedValue.next;
  }
  return attributes;
};

const validateEndpointUrl = (value: string): void => {
  if (/TWITCH_[A-Z0-9_]*ACCESS_TOKEN/i.test(value)) {
    throw new Error('urlfetch access tokens must only be sent in request headers or body.');
  }
  if (/[{}]/.test(value.match(/^https:\/\/([^/?#]*)/i)?.[1] || '')) {
    throw new Error('urlfetch URL host cannot contain template variables.');
  }

  let endpointUrl: URL;
  try {
    endpointUrl = new URL(value.replace(/\{[a-z][a-z0-9_]*\}/g, 'placeholder'));
  } catch {
    throw new Error('urlfetch requires a valid HTTPS URL.');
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
    throw new Error('urlfetch only supports public HTTPS endpoints.');
  }
};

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
    throw new Error('urlfetch endpoint definition is incomplete.');
  }
  if (!CHAT_COMMAND_ENDPOINT_METHODS.includes(endpoint.method)) {
    throw new Error('urlfetch method must be GET, POST, PUT, PATCH, or DELETE.');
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
    throw new Error('urlfetch optional arguments must be unique argument names.');
  }
  validateEndpointUrl(endpoint.url);
  if (
    !endpoint.response.trim()
    || !endpoint.error.trim()
    || endpoint.response.length > 1_000
    || endpoint.error.length > 1_000
  ) {
    throw new Error('urlfetch requires both response and error templates.');
  }
  for (const [name, value] of Object.entries(endpoint.headers)) {
    if (
      !/^[a-z0-9-]+$/i.test(name)
      || DISALLOWED_HEADER_NAMES.has(name.toLowerCase())
      || typeof value !== 'string'
      || /[\r\n]/.test(value)
      || value.length > 4_096
    ) {
      throw new Error(`urlfetch header "${name}" is not allowed.`);
    }
    if (
      name.toLowerCase() === 'authorization'
      && !/^Bearer\s+\{?TWITCH_(?:BOT|USER)_ACCESS_TOKEN\}?$/.test(value)
    ) {
      throw new Error('urlfetch Authorization must use a supported Twitch access-token placeholder.');
    }
    if (
      name.toLowerCase() !== 'authorization'
      && /\bTWITCH_(?:BOT|USER)_ACCESS_TOKEN\b/.test(value)
    ) {
      throw new Error('urlfetch access-token placeholders are only allowed in Authorization.');
    }
  }
  if (
    endpoint.body !== undefined
    && (
      JSON.stringify(endpoint.body).length > MAX_ENDPOINT_RESPONSE_BYTES
      || /(?:access_token|refresh_token|client_secret|authorization)/i.test(JSON.stringify(endpoint.body))
    )
  ) {
    throw new Error('urlfetch request bodies cannot contain credential fields.');
  }
  const validateCommandReferences = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(validateCommandReferences);
      return;
    }
    if (typeof value === 'string') return;
    if (!value || typeof value !== 'object') return;
    const record = value as Record<string, unknown>;
    const referenceKey = '$subcommand' in record
      ? '$subcommand'
      : '$command' in record ? '$command' : undefined;
    if (referenceKey) {
      const keys = Object.keys(record);
      if (
        keys.length !== 2
        || !keys.includes('arguments')
        || typeof record[referenceKey] !== 'string'
        || !/^![a-z0-9]+$/i.test(record[referenceKey] as string)
        || !record.arguments
        || typeof record.arguments !== 'object'
        || Array.isArray(record.arguments)
        || Object.keys(record.arguments).length === 0
      ) {
        throw new Error('urlfetch command references require an alias and named arguments.');
      }
      for (const [name, argument] of Object.entries(record.arguments)) {
        if (
          !/^[a-z][a-z0-9_]*$/i.test(name)
          || (typeof argument !== 'string'
            && (!Array.isArray(argument) || argument.some((item) => typeof item !== 'string')))
        ) {
          throw new Error('urlfetch command arguments must be named strings or string arrays.');
        }
      }
      return;
    }
    Object.values(record).forEach(validateCommandReferences);
  };
  validateCommandReferences(endpoint.body);
};

export const parseUrlFetchDirective = (value: string): ChatCommandEndpoint => {
  const directive = value.trim();
  const match = directive.match(/^\$\(\s*urlfetch\s+([\s\S]*?)\s*\)$/i);
  if (!match) throw new Error('Endpoint commands must use the $(urlfetch ...) directive.');

  const attributes = parseAttributes(match[1]);
  const allowedAttributes = new Set(['method', 'url', 'headers', 'body', 'optional', 'response', 'error']);
  const unknownAttribute = Object.keys(attributes).find((key) => !allowedAttributes.has(key));
  if (unknownAttribute) throw new Error(`urlfetch attribute "${unknownAttribute}" is not supported.`);

  const method = attributes.method?.toUpperCase();
  if (!method || !CHAT_COMMAND_ENDPOINT_METHODS.includes(method as ChatCommandEndpointMethod)) {
    throw new Error('urlfetch method must be GET, POST, PUT, PATCH, or DELETE.');
  }
  if (!attributes.url || !attributes.response || !attributes.error) {
    throw new Error('urlfetch requires method, url, response, and error.');
  }

  const headers = attributes.headers ? parseJsonObject(attributes.headers, 'headers') : {};
  if (Object.values(headers).some((header) => typeof header !== 'string')) {
    throw new Error('urlfetch header values must be strings.');
  }
  const endpoint: ChatCommandEndpoint = {
    method: method as ChatCommandEndpointMethod,
    url: attributes.url,
    headers: headers as Record<string, string>,
    ...(attributes.body ? { body: parseJsonObject(attributes.body, 'body') } : {}),
    ...(attributes.optional
      ? { optionalArguments: attributes.optional.split(',').map((name) => name.trim().toLowerCase()) }
      : {}),
    response: attributes.response,
    error: attributes.error,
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

export const parseEndpointArguments = (
  value: string,
  positionalArgumentName?: string,
): Record<string, string | string[]> => {
  const argumentsByName: Record<string, string | string[]> = {};
  if (!value.trim()) return argumentsByName;

  const sections = splitTopLevelCommandSections(value);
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
    argumentsByName[name] = name === 'tags' || (!isQuoted && rawValue.includes(','))
      ? rawValue.split(',').map((item) => sanitizeText(item))
      : rawValue;
    const parsed = argumentsByName[name];
    if (Array.isArray(parsed) && parsed.some((item) => !item)) {
      throw new Error(`Endpoint argument "${name}" contains an empty array item.`);
    }
  }
  return argumentsByName;
};

const isCredentialPlaceholder = (value: string): boolean => /^TWITCH_[A-Z0-9_]+$/.test(value);

const getCredential = async (name: string): Promise<string | undefined> => {
  if (
    name === 'TWITCH_BOT_CLIENT_ID'
    || name === 'TWITCH_USER_CLIENT_ID'
    || name === 'TWITCH_CLIENT_ID'
  ) {
    return process.env.CLIENT_ID;
  }
  if (name === 'TWITCH_BROADCASTER_ID' || name === 'TWITCH_USER_ID') {
    return process.env.BROADCAST_ACCOUNT_ID;
  }
  if (name === 'TWITCH_BOT_USER_ID') return process.env.BOT_ACCOUNT_ID;
  if (name === 'TWITCH_BOT_ACCESS_TOKEN') {
    return (await getBotTokens({ avoidLogin: true }))?.access_token;
  }
  if (name === 'TWITCH_USER_ACCESS_TOKEN') {
    return (await getBroadcastTokens({ avoidLogin: true }))?.access_token;
  }
  throw new Error(`urlfetch credential "${name}" is not supported.`);
};

const resolveCredentials = async (endpoint: ChatCommandEndpoint): Promise<Record<string, string>> => {
  const serializedEndpoint = JSON.stringify({
    url: endpoint.url,
    headers: endpoint.headers,
    body: endpoint.body,
  });
  const names = new Set(
    [...serializedEndpoint.matchAll(/\b(TWITCH_[A-Z0-9_]+)\b/g)].map((match) => match[1]),
  );
  const credentials: Record<string, string> = {};
  for (const name of names) {
    const credential = await getCredential(name);
    if (!credential) throw new Error(`Required urlfetch credential "${name}" is unavailable.`);
    credentials[name] = credential;
  }
  return credentials;
};

export const getChatCommandEndpointArgumentNames = (endpoint: ChatCommandEndpoint): Set<string> => new Set(
  [...JSON.stringify({ url: endpoint.url, body: endpoint.body }).matchAll(/\{([a-z][a-z0-9_]*)\}/gi)]
    .filter((match) => !isCredentialPlaceholder(match[1]))
    .map((match) => match[1].toLowerCase()),
);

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
  const targetIndex = directTargetIndex >= 0
    ? directTargetIndex
    : normalizedTarget === 'game'
      ? bodyFields.findIndex((field) => field.toLowerCase() === 'game_id')
      : -1;
  if (targetIndex < 0) throw new Error(`El campo "${targetField}" no existe en el body del endpoint.`);
  if (values.length > bodyFields.length - targetIndex) {
    throw new Error('Hay más valores predeterminados que campos disponibles desde el campo indicado.');
  }

  return Object.fromEntries(values.map((rawValue, index) => {
    const bodyField = bodyFields[targetIndex + index];
    const field = bodyField.toLowerCase();
    const rawValues = Array.isArray(rawValue) ? rawValue : [rawValue];
    if (rawValues.some((item) => typeof item !== 'string' || !sanitizeText(item))) {
      throw new Error(`El valor predeterminado para "${field}" está vacío o no es válido.`);
    }

    if (field === 'tags') {
      const tags = sanitizeTags(rawValues.flatMap((item) => item.split(',')));
      if (!tags.length) throw new Error('Los valores predeterminados para "tags" no son válidos.');
      return [field, tags];
    }
    if (rawValues.length > 1 && !Array.isArray(bodyRecord[bodyField])) {
      throw new Error(`El campo "${field}" requiere un único valor.`);
    }
    const sanitizedValues = rawValues.map(sanitizeText);
    if (sanitizedValues.length === 0) {
      throw new Error(`El valor predeterminado para "${field}" no es válido.`);
    }
    if (Array.isArray(bodyRecord[bodyField])) return [field, sanitizedValues];
    const value = sanitizedValues[0];
    if (field === 'game_id' && !/^\d{1,20}$/.test(value)) {
      throw new Error('El valor predeterminado para "game_id" debe ser un ID de categoría de Twitch.');
    }
    if (field === 'title') {
      const title = sanitizeTitle(value);
      if (!title) throw new Error('El valor predeterminado para "title" no es válido.');
      return [field, title];
    }
    return [field, value];
  }));
};

const parseAliasReference = (
  value: string,
): {
  alias: string;
  argumentsByName?: Record<string, string>;
} | undefined => {
  const match = value.trim().match(
    /^(![a-z0-9]+)(?:\s+(?:([a-z][a-z0-9_]*)=)?\{([a-z][a-z0-9_]*)\})?$/i,
  );
  if (!match) return undefined;
  if (!match[3]) return { alias: match[1] };
  return {
    alias: match[1],
    argumentsByName: { [match[2] || match[3]]: match[3] },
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

const replaceUrlTemplates = (
  value: string,
  credentials: Record<string, string>,
  argumentsByName: Record<string, string | string[]>,
): string => value.replace(/\{([A-Za-z][A-Za-z0-9_]*)\}/g, (_match, name: string) => {
  const key = name.toLowerCase();
  if (name in credentials) return encodeURIComponent(credentials[name]);
  const argument = argumentsByName[key];
  if (typeof argument !== 'string') {
    throw new Error(`urlfetch URL placeholder "${key}" requires one scalar argument.`);
  }
  return encodeURIComponent(argument);
}).replace(/\b(TWITCH_[A-Z0-9_]+)\b/g, (name) => {
  const credential = credentials[name];
  if (!credential) throw new Error(`Required urlfetch credential "${name}" is unavailable.`);
  return encodeURIComponent(credential);
});

const replaceHeaderTemplates = (
  value: string,
  credentials: Record<string, string>,
): string => value.replace(/\{?(TWITCH_[A-Z0-9_]+)\}?/g, (_match, name: string) => {
  const credential = credentials[name];
  if (!credential) throw new Error(`Required urlfetch credential "${name}" is unavailable.`);
  return credential;
});

const replaceBodyTemplates = async (
  value: unknown,
  credentials: Record<string, string>,
  argumentsByName: ChatCommandEndpointArguments,
  optionalArguments: Set<string>,
  resolveCommandReference: ChatCommandReferenceResolver | undefined,
  defaultBodyValues: Record<string, string | string[]> | undefined,
  parentKey = '',
): Promise<unknown> => {
  if (Array.isArray(value)) {
    const items = await Promise.all(value.map((item) => replaceBodyTemplates(
      item,
      credentials,
      argumentsByName,
      optionalArguments,
      resolveCommandReference,
      defaultBodyValues,
    )));
    if (items.some((item) => item === undefined)) {
      throw new Error('Optional endpoint arguments cannot be used as array items.');
    }
    return items;
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const referenceKey = '$subcommand' in record
      ? '$subcommand'
      : '$command' in record ? '$command' : undefined;
    if (referenceKey) {
      if (!resolveCommandReference) throw new Error('urlfetch command references are not available in this context.');
      const childArguments = Object.fromEntries(
        Object.entries(record.arguments as Record<string, string | string[]>).map(([name, argument]) => {
          const resolveArgument = (item: string): string => {
            const exactPlaceholder = item.match(/^\{([A-Za-z][A-Za-z0-9_]*)\}$/);
            if (exactPlaceholder) {
              const resolved = argumentsByName[exactPlaceholder[1].toLowerCase()];
              if (resolved === undefined) {
                throw new Error(`Missing endpoint argument "${exactPlaceholder[1].toLowerCase()}".`);
              }
              if (Array.isArray(resolved)) {
                throw new Error('urlfetch command arguments must resolve to scalar values.');
              }
              return resolved;
            }
            const sanitized = sanitizeText(item);
            if (!sanitized) throw new Error('urlfetch command arguments cannot be empty.');
            return sanitized;
          };
          return [name, Array.isArray(argument) ? argument.map(resolveArgument) : resolveArgument(argument)];
        }),
      ) as ChatCommandEndpointArguments;
      const alias = record[referenceKey] as string;
      const referenceKind: ChatCommandReferenceKind = referenceKey === '$subcommand' ? 'subcommand' : 'command';
      const result = sanitizeText(await resolveCommandReference(alias, childArguments, referenceKind));
      if (!result) throw new Error(`Command "${alias}" returned an empty value.`);
      if (parentKey.toLowerCase() === 'game_id' && !/^\d{1,20}$/.test(result)) {
        throw new Error('Command value for "game_id" must be a Twitch category ID.');
      }
      return result;
    }
    const entries = await Promise.all(
      Object.entries(record).map(async ([key, child]) => {
        const defaultValue = parentKey === '' ? defaultBodyValues?.[key.toLowerCase()] : undefined;
        const hasExplicitArgument = argumentsByName[key.toLowerCase()] !== undefined;
        const useDefault = defaultValue !== undefined
          && (key.toLowerCase() === 'game_id' || !hasExplicitArgument);
        let bodyValue = useDefault ? defaultValue : child;
        if (useDefault && key.toLowerCase() === 'game_id') {
          if (typeof bodyValue !== 'string' || !/^\d{1,20}$/.test(bodyValue)) {
            throw new Error('El valor predeterminado para "game_id" debe ser un ID de categoría de Twitch.');
          }
        } else if (useDefault && key.toLowerCase() === 'title') {
          if (typeof bodyValue !== 'string') throw new Error('El valor predeterminado para "title" debe ser texto.');
          bodyValue = sanitizeTitle(bodyValue);
          if (!bodyValue) throw new Error('El valor predeterminado para "title" no es válido.');
        } else if (useDefault && key.toLowerCase() === 'tags') {
          const tags = sanitizeTags(Array.isArray(bodyValue) ? bodyValue : [bodyValue]);
          if (!tags.length) throw new Error('Los valores predeterminados para "tags" no son válidos.');
          bodyValue = tags;
        }
        return [
          key,
          await replaceBodyTemplates(
            bodyValue,
            credentials,
            argumentsByName,
            optionalArguments,
            resolveCommandReference,
            defaultBodyValues,
            key,
          ),
        ] as const;
      }),
    );
    return Object.fromEntries(entries.filter(([, child]) => child !== undefined));
  }
  if (typeof value !== 'string') return value;

  const aliasReference = parseAliasReference(value);
  if (aliasReference) {
    if (!resolveCommandReference) throw new Error('urlfetch command references are not available in this context.');
    const isArgumentForwarding = aliasReference.argumentsByName === undefined;
    const childArguments = aliasReference.argumentsByName
      ? Object.fromEntries(
        Object.entries(aliasReference.argumentsByName).map(([name, template]) => {
          const argumentName = template.toLowerCase();
          const argument = argumentsByName[argumentName];
          if (argument === undefined) throw new Error(`Missing endpoint argument "${argumentName}".`);
          return [name, argument];
        }),
      ) as ChatCommandEndpointArguments
      : argumentsByName;
    const result = sanitizeText(await resolveCommandReference(
      aliasReference.alias,
      childArguments,
      'alias',
      isArgumentForwarding,
    ));
    if (!result) throw new Error(`Command "${aliasReference.alias}" returned an empty value.`);
    if (parentKey.toLowerCase() === 'game_id' && !/^\d{1,20}$/.test(result)) {
      throw new Error('Command value for "game_id" must be a Twitch category ID.');
    }
    return result;
  }

  const exactPlaceholder = value.match(/^\{([A-Za-z][A-Za-z0-9_]*)\}$/);
  if (exactPlaceholder) {
    const [, name] = exactPlaceholder;
    if (name in credentials) return credentials[name];
    const argument = argumentsByName[name.toLowerCase()];
    if (argument === undefined) {
      if (optionalArguments.has(name.toLowerCase())) return undefined;
      throw new Error(`Missing endpoint argument "${name.toLowerCase()}".`);
    }
    if (parentKey.toLowerCase() === 'tags') {
      const tags = sanitizeTags(Array.isArray(argument) ? argument : [argument]);
      if (!tags.length) throw new Error('Endpoint argument "tags" must contain valid tags.');
      return tags;
    }
    if (parentKey.toLowerCase() === 'title') {
      if (typeof argument !== 'string') throw new Error('Endpoint argument "title" must be a scalar value.');
      const title = sanitizeTitle(argument);
      if (!title) throw new Error('Endpoint argument "title" must contain text.');
      return title;
    }
    if (parentKey.toLowerCase() === 'game_id') {
      if (typeof argument !== 'string' || !/^\d{1,20}$/.test(argument)) {
        throw new Error('Endpoint argument "game" must be a Twitch category ID.');
      }
    }
    return argument;
  }

  const exactCredential = value.match(/^(TWITCH_[A-Z0-9_]+)$/);
  if (exactCredential) {
    const credential = credentials[exactCredential[1]];
    if (!credential) throw new Error(`Required urlfetch credential "${exactCredential[1]}" is unavailable.`);
    return credential;
  }
  return value.replace(/\{?(TWITCH_[A-Z0-9_]+)\}?/g, (_match, name: string) => {
    const credential = credentials[name];
    if (!credential) throw new Error(`Required urlfetch credential "${name}" is unavailable.`);
    return credential;
  });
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

const renderTemplate = (template: string, context: Record<string, unknown>): string => {
  const message = sanitizeText(template.replace(/\bENDPOINT_(?:RESPONSE|ERROR)(?:\.[A-Za-z0-9_-]+)*/g, (path) => {
    const name = path.startsWith('ENDPOINT_RESPONSE') ? 'ENDPOINT_RESPONSE' : 'ENDPOINT_ERROR';
    const value = resolveResponsePath(context[name], path);
    return value === undefined || value === null
      ? ''
      : typeof value === 'string' ? value : JSON.stringify(value);
  }));
  const characters = [...message];
  return characters.length > MAX_CHAT_RESPONSE_LENGTH
    ? `${characters.slice(0, MAX_CHAT_RESPONSE_LENGTH - 3).join('')}...`
    : message;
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

export const executeChatCommandEndpoint = async (
  endpoint: ChatCommandEndpoint,
  argumentInput: string | ChatCommandEndpointArguments,
  resolveCommandReference?: ChatCommandReferenceResolver,
  defaultBodyValues?: Record<string, string | string[]>,
): Promise<string> => {
  validateChatCommandEndpoint(endpoint);
  const allowedArguments = getChatCommandEndpointArgumentNames(endpoint);
  const optionalArguments = new Set((endpoint.optionalArguments || []).map((name) => name.toLowerCase()));
  const positionalArgumentName = [...allowedArguments].find((name) => !optionalArguments.has(name));
  const argumentsByName = normalizeEndpointArguments(
    typeof argumentInput === 'string'
      ? parseEndpointArguments(argumentInput, positionalArgumentName)
      : argumentInput,
  );
  const unexpectedArgument = Object.keys(argumentsByName).find((name) => !allowedArguments.has(name));
  if (unexpectedArgument) throw new Error(`Endpoint argument "${unexpectedArgument}" is not used by the command.`);
  for (const name of allowedArguments) {
    if (!name.startsWith('TWITCH_') && !optionalArguments.has(name) && !(name in argumentsByName)) {
      throw new Error(`Missing endpoint argument "${name}".`);
    }
  }
  for (const name of optionalArguments) {
    if (allowedArguments.has(name) && endpoint.url.includes(`{${name}}`) && !(name in argumentsByName)) {
      throw new Error(`Optional endpoint argument "${name}" cannot be used in the URL.`);
    }
  }

  const credentials = await resolveCredentials(endpoint);
  const requestUrl = replaceUrlTemplates(endpoint.url, credentials, argumentsByName);
  const requestHeaders = Object.fromEntries(
    Object.entries(endpoint.headers).map(([name, value]) => [
      name,
      replaceHeaderTemplates(value, credentials),
    ]),
  );
  const requestBody = endpoint.body === undefined
    ? undefined
    : await replaceBodyTemplates(
      endpoint.body,
      credentials,
      argumentsByName,
      optionalArguments,
      resolveCommandReference,
      defaultBodyValues,
    );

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
    return renderTemplate(endpoint.error, { ENDPOINT_ERROR: safeError });
  }

  const responseData = redactSecrets(response.data, credentials);
  if (response.status < 200 || response.status >= 300) {
    return renderTemplate(endpoint.error, {
      ENDPOINT_ERROR: { status: response.status, data: responseData },
    });
  }
  return renderTemplate(endpoint.response, { ENDPOINT_RESPONSE: responseData });
};
