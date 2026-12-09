/** What a COMMAND_EXECUTED message carries (redacted by the server). */
export interface OverlayBotMessage {
  type?: unknown;
  key?: unknown;
  value?: Record<string, unknown>;
}

export type TemplateContext = Record<string, unknown>;

const PLACEHOLDER = /\{([A-Z][A-Z0-9_]*(?:\.[A-Za-z0-9_-]+)*)\}/g;

const recordOf = (value: unknown): Record<string, unknown> => (
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
);

const firstString = (...values: unknown[]): string => {
  for (const value of values) {
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return '';
};

/** The variables an element can use, from the event that fired it. */
export const templateContext = (message: OverlayBotMessage, overlayHost: string): TemplateContext => {
  const value = recordOf(message.value);
  const data = recordOf(value.data);
  const event = recordOf(value.event);
  const user = recordOf(value.user);
  const username = firstString(user.username, event.username, data.user_name, data.user_login, data.username, data.user);
  const displayName = firstString(user.displayName, data.user_name, data.from_broadcaster_user_name, data.broadcaster_user_name, username);
  const eventMessage = firstString(event.message, data.user_input, data.message);
  return {
    DATA: value.data ?? {},
    USER: {
      ...user,
      username,
      displayName,
      ...(typeof user.isSubscriber === 'boolean' ? { isSub: user.isSubscriber } : {}),
    },
    VALUE: typeof value.commandValue === 'string' ? value.commandValue : firstString(eventMessage, username),
    MESSAGE: eventMessage,
    RESPONSE: firstString(value.response),
    SILENT_RESPONSE: firstString(value.silentResponse),
    ENDPOINT_RESPONSE: value.endpointResponse ?? {},
    EVENT_NAME: firstString(event.key, message.key),
    EVENT_TYPE: firstString(event.sourceType, value.source),
    EVENT: event,
    OVERLAY_HOST: overlayHost,
  };
};

const valueAtPath = (context: TemplateContext, path: string): unknown => {
  let value: unknown = context;
  for (const part of path.split('.')) {
    if (['__proto__', 'prototype', 'constructor'].includes(part)) return undefined;
    if (Array.isArray(value)) {
      if (!/^\d+$/.test(part)) return undefined;
      value = value[Number(part)];
      continue;
    }
    const record = recordOf(value);
    if (!Object.prototype.hasOwnProperty.call(record, part)) return undefined;
    value = record[part];
  }
  return value;
};

const variableText = (value: unknown): string => {
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (value === null || value === undefined) return '';
  try { return JSON.stringify(value); } catch { return ''; }
};

const escapeHtml = (value: string): string => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

/** The text of one variable of rich text: empty when the run does not have it. */
export const resolveVariable = (context: TemplateContext, name: string): string => variableText(valueAtPath(context, name));

/** Plain text: unknown variables stay as they were written. */
export const interpolateText = (template: string, context: TemplateContext): string => template.replace(
  PLACEHOLDER,
  (placeholder, path: string) => {
    const value = valueAtPath(context, path);
    return value === undefined ? placeholder : variableText(value);
  },
);

/** HTML: values are escaped, and <script> and <style> blocks are left as written. */
export const interpolateHtml = (template: string, context: TemplateContext): string => {
  const protectedBlock = /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
  const render = (part: string) => part.replace(PLACEHOLDER, (placeholder, path: string) => {
    const value = valueAtPath(context, path);
    return value === undefined ? placeholder : escapeHtml(variableText(value));
  });
  let result = '';
  let offset = 0;
  for (const match of template.matchAll(protectedBlock)) {
    result += render(template.slice(offset, match.index)) + match[0];
    offset = match.index + match[0].length;
  }
  return result + render(template.slice(offset));
};

/**
 * A web page URL: values after `?` or `#` are encoded as one parameter, values before go as they
 * are (a variable holding a whole URL). Only an https URL without credentials is returned.
 */
export const interpolateUrl = (template: string, context: TemplateContext): string | undefined => {
  const queryStart = template.search(/[?#]/);
  const rendered = template.replace(PLACEHOLDER, (_placeholder, path: string, offset: number) => {
    const text = variableText(valueAtPath(context, path));
    return queryStart >= 0 && offset > queryStart ? encodeURIComponent(text) : text;
  });
  try {
    const url = new URL(rendered);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
};
