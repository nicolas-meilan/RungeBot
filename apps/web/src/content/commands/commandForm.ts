import type { Command, CreateCommand } from '@runge-bot/contracts/channels';
import i18n from '../../i18n';

export const REQUEST_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

const ROLE_KEYS = {
  BASIC: 'roles.BASIC',
  SUBSCRIPTOR: 'roles.SUBSCRIPTOR',
  VIP: 'roles.VIP',
  MOD: 'roles.MOD',
  BOT: 'roles.BOT',
  BROADCASTER: 'roles.BROADCASTER',
} as const;

/** Who a role is, in the panel's language; an unknown role shows as it is. */
export const roleLabel = (role: string): string => (
  role in ROLE_KEYS ? i18n.t(ROLE_KEYS[role as keyof typeof ROLE_KEYS]) : role
);

/** The order the panel shows the roles in; the broadcaster is not one a command lists, but the editor shows it. */
export const ROLE_DISPLAY_ORDER = ['BASIC', 'VIP', 'SUBSCRIPTOR', 'MOD', 'BOT', 'BROADCASTER'] as const;

const byDisplayOrder = (roles: readonly string[]): string[] => [...roles].sort((first, second) => (
  ROLE_DISPLAY_ORDER.indexOf(first as typeof ROLE_DISPLAY_ORDER[number]) - ROLE_DISPLAY_ORDER.indexOf(second as typeof ROLE_DISPLAY_ORDER[number])
));

/** Who can run a command, in short: everyone, only the broadcaster, or its roles. */
export const allowedRolesLabel = (roles: readonly string[]): string => {
  if (roles.includes('BASIC')) return roleLabel('BASIC');
  if (roles.length === 0) return i18n.t('roles.onlyBroadcaster');
  return byDisplayOrder(roles).map(roleLabel).join(' · ');
};

export interface Header {
  name: string;
  value: string;
}

/** A command as its form edits it: text fields, split into the definition on save. */
export interface CommandForm {
  aliases: string;
  response: string;
  description: string;
  /** Each role on its own; BASIC is everyone, none is only the broadcaster. */
  allowedRoles: string[];
  isSubcommand: boolean;
  argumentSeparator: string;
  optionalArguments: string;
  /** Seconds, as typed; empty or 0 is no cooldown. */
  cooldownSeconds: string;
  hasRequest: boolean;
  method: string;
  url: string;
  headers: Header[];
  body: string;
  requestError: string;
  /** What came with the Twitch preset that filled the form. */
  preset?: { definition: CreateCommand['definition']; subcommands: CreateCommand[]; needsBotMod: boolean; needsNewLogin: boolean };
}

export const EMPTY_COMMAND_FORM: CommandForm = {
  aliases: '',
  response: '',
  description: '',
  allowedRoles: ['BASIC'],
  isSubcommand: false,
  argumentSeparator: '/',
  optionalArguments: '',
  cooldownSeconds: '',
  hasRequest: false,
  method: 'GET',
  url: '',
  headers: [],
  body: '',
  requestError: '',
};

export const words = (text: string): string[] => text.split(/[\s,]+/).filter(Boolean);

export const aliasLabel = (alias: string): string => `!${alias}`;

/** The endpoint request of a command, as the template engine stores it. */
export interface CommandRequest {
  method?: string;
  url?: string;
  headers?: Record<string, string>;
  body?: unknown;
  error?: string;
}

export const readRequest = (command: Pick<Command, 'definition'>): CommandRequest | undefined => (
  command.definition.request as CommandRequest | undefined
);

export const toCommandForm = (command: Command | CreateCommand): CommandForm => {
  const { aliases, definition, description = '', allowedRoles = ['BASIC'], isSubcommand = false } = command;
  const request = readRequest(command);
  return {
    aliases: aliases.map(aliasLabel).join(' '),
    response: definition.response,
    description,
    allowedRoles,
    isSubcommand,
    argumentSeparator: definition.argumentSeparator ?? '',
    optionalArguments: (definition.optionalArguments ?? []).join(' '),
    cooldownSeconds: definition.cooldownSeconds ? String(definition.cooldownSeconds) : '',
    hasRequest: request !== undefined,
    method: request?.method ?? 'GET',
    url: request?.url ?? '',
    headers: Object.entries(request?.headers ?? {}).map(([name, value]) => ({ name, value })),
    body: request?.body === undefined ? '' : JSON.stringify(request.body, null, 2),
    requestError: request?.error ?? '',
  };
};

/** Parses a JSON object typed in a form; the error names the field. */
export const parseJsonObject = (text: string, field: string): Record<string, unknown> => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(i18n.t('errors.invalidJson', { field }));
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(i18n.t('errors.notJsonObject', { field }));
  return parsed as Record<string, unknown>;
};

/**
 * The body of POST /commands and PUT /commands/:alias. Throws only for what the server could not
 * read (JSON); the rules of the command are the server's, which answers with the chat's message.
 */
export const toCommandBody = (form: CommandForm): CreateCommand => {
  const optionalArguments = words(form.optionalArguments);
  const headers = form.headers.filter(({ name }) => name.trim());
  return {
    aliases: words(form.aliases),
    description: form.description,
    allowedRoles: form.allowedRoles.includes('BASIC') ? ['BASIC'] : form.allowedRoles,
    isSubcommand: form.isSubcommand,
    definition: {
      response: form.response,
      ...(form.argumentSeparator ? { argumentSeparator: form.argumentSeparator } : {}),
      ...(optionalArguments.length ? { optionalArguments } : {}),
      ...(form.cooldownSeconds.trim() && Number(form.cooldownSeconds) !== 0 ? { cooldownSeconds: Number(form.cooldownSeconds) } : {}),
      ...(form.hasRequest ? {
        request: {
          method: form.method,
          url: form.url.trim(),
          headers: Object.fromEntries(headers.map(({ name, value }) => [name.trim(), value])),
          ...(form.body.trim() ? { body: parseJsonObject(form.body, i18n.t('commandEditor.bodyField')) } : {}),
          error: form.requestError,
        },
      } : {}),
    },
  };
};
