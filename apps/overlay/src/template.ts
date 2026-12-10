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

/** Characters of a value that would end an unquoted attribute value; their references read the same. */
const escapeUnquoted = (value: string): string => value.replace(/[\s=`]/g, (character) => `&#${character.charCodeAt(0)};`);

/**
 * A value inside an inline event handler (`onload="show('{MESSAGE}')"`): everything but plain
 * letters, digits, spaces, and `_.-` becomes a \u escape, so it reads the same inside a JS string
 * and cannot end it or run as code outside one.
 */
const escapeScript = (value: string): string => value.replace(
  /[^A-Za-z0-9 _.-]/g,
  (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
);

const URL_ATTRIBUTES = new Set(['href', 'src', 'action', 'formaction', 'data', 'xlink:href']);

type HtmlSlot = { kind: 'text' } | { kind: 'tag' } | { kind: 'value'; name: string; quoted: boolean; from: number };

interface HtmlSpan {
  from: number;
  to: number;
  slot: HtmlSlot;
}

/** The tags of an HTML template and the values of their attributes, in order (comments are text). */
const htmlSpans = (html: string): HtmlSpan[] => {
  const spans: HtmlSpan[] = [];
  let index = 0;
  while (index < html.length) {
    const open = html.indexOf('<', index);
    if (open < 0) break;
    if (html.startsWith('<!--', open)) {
      const close = html.indexOf('-->', open + 4);
      index = close < 0 ? html.length : close + 3;
      continue;
    }
    if (!/^<\/?[A-Za-z]/.test(html.slice(open, open + 3))) {
      index = open + 1;
      continue;
    }
    let at = open + 1;
    while (at < html.length && !/[\s/>]/.test(html[at]!)) at++;
    for (;;) {
      while (at < html.length && /[\s/]/.test(html[at]!)) at++;
      if (at >= html.length || html[at] === '>') break;
      const nameStart = at;
      at++;
      while (at < html.length && !/[\s/>=]/.test(html[at]!)) at++;
      const name = html.slice(nameStart, at).toLowerCase();
      while (at < html.length && /\s/.test(html[at]!)) at++;
      if (html[at] !== '=') continue;
      at++;
      while (at < html.length && /\s/.test(html[at]!)) at++;
      const quote = html[at];
      if (quote === '"' || quote === "'") {
        const close = html.indexOf(quote, at + 1);
        const end = close < 0 ? html.length : close;
        spans.push({ from: at + 1, to: end, slot: { kind: 'value', name, quoted: true, from: at + 1 } });
        at = end + 1;
      } else {
        const from = at;
        while (at < html.length && !/[\s>]/.test(html[at]!)) at++;
        spans.push({ from, to: at, slot: { kind: 'value', name, quoted: false, from } });
      }
    }
    spans.push({ from: open, to: Math.min(at + 1, html.length), slot: { kind: 'tag' } });
    index = at + 1;
  }
  return spans;
};

/** Where a position of the template falls: an attribute value, elsewhere inside a tag, or text. */
const slotAt = (spans: HtmlSpan[], offset: number): HtmlSlot => {
  const value = spans.find(({ from, to, slot }) => slot.kind === 'value' && offset >= from && offset < to);
  if (value) return value.slot;
  return spans.some(({ from, to }) => offset > from && offset < to) ? { kind: 'tag' } : { kind: 'text' };
};

/** One value written where the template put its variable, so it stays a value there. */
const htmlValue = (text: string, slot: HtmlSlot, template: string, offset: number): string => {
  if (slot.kind === 'text') return escapeHtml(text);
  if (slot.kind === 'tag') return escapeUnquoted(escapeHtml(text));
  let value = text;
  if (slot.name.startsWith('on')) value = escapeScript(value);
  else if (slot.name === 'srcdoc') value = escapeHtml(value);
  else if (URL_ATTRIBUTES.has(slot.name) && !template.slice(slot.from, offset).trim()
    && /^(?:javascript|vbscript):/i.test([...value].filter((character) => character.charCodeAt(0) > 0x20).join(''))) value = '';
  const escaped = escapeHtml(value);
  return slot.quoted ? escaped : escapeUnquoted(escaped);
};

/**
 * HTML: values are escaped for where they go (text, an attribute value, an inline event handler),
 * so a value never adds tags, attributes, or code. <script> and <style> blocks are left as written.
 */
export const interpolateHtml = (template: string, context: TemplateContext): string => {
  const protectedBlock = /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
  const render = (part: string) => {
    const spans = htmlSpans(part);
    return part.replace(PLACEHOLDER, (placeholder, path: string, offset: number) => {
      const value = valueAtPath(context, path);
      return value === undefined ? placeholder : htmlValue(variableText(value), slotAt(spans, offset), part, offset);
    });
  };
  let result = '';
  let offset = 0;
  for (const match of template.matchAll(protectedBlock)) {
    result += render(template.slice(offset, match.index)) + match[0];
    offset = match.index + match[0].length;
  }
  return result + render(template.slice(offset));
};

/**
 * The host a web page URL template fixes, as a check of the final host: the literal host, or the
 * literal text around the variables written in it (a variable may fill a part of the host, never
 * move it to another site). Undefined when a variable is the whole URL or the whole host.
 */
const hostCheck = (template: string): ((host: string) => boolean) | undefined => {
  const authority = /^https:\/\/([^/?#]*)/i.exec(template)?.[1];
  if (authority === undefined) return undefined;
  const variables = [...authority.matchAll(PLACEHOLDER)];
  const normalized = (host: string): string => {
    try { return new URL(`https://${host}`).host; } catch { return host.toLowerCase(); }
  };
  if (!variables.length) {
    const expected = normalized(authority);
    return (host) => host === expected;
  }
  const first = variables[0]!;
  const last = variables[variables.length - 1]!;
  const head = authority.slice(0, first.index).toLowerCase();
  const tail = authority.slice(last.index + last[0].length).toLowerCase();
  if (!head && !tail) return undefined;
  // Nothing after the variables: they may add the path (or a port), never more host.
  if (!tail) {
    const expected = normalized(head);
    return (host) => host === expected || host.startsWith(`${expected}:`);
  }
  return (host) => host.length >= head.length + tail.length && host.startsWith(head) && host.endsWith(tail);
};

/**
 * A web page URL: values after `?` or `#` are encoded as one parameter, values before go as they
 * are (a variable holding a whole URL). Only an https URL without credentials is returned, on the
 * host the template wrote when it wrote one.
 */
export const interpolateUrl = (template: string, context: TemplateContext): string | undefined => {
  const queryStart = template.search(/[?#]/);
  const rendered = template.replace(PLACEHOLDER, (_placeholder, path: string, offset: number) => {
    const text = variableText(valueAtPath(context, path));
    return queryStart >= 0 && offset > queryStart ? encodeURIComponent(text) : text;
  });
  try {
    const url = new URL(rendered);
    if (url.protocol !== 'https:' || url.username || url.password) return undefined;
    const check = hostCheck(template);
    return !check || check(url.host) ? url.href : undefined;
  } catch {
    return undefined;
  }
};
