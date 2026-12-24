import type { UserRole } from '../../actions/userRoles';
import type { ChatCommand } from '../../domain/commands';
import type { ChatCommandChanges, CommandService } from '../../useCases/commands';
import type { AiHelperChange } from './tools';

/*
 * The ready-made commands the panel offers with a message. The model only says whether one of them is
 * what was asked, in a question of its own: with the tools at hand, small models write the command
 * again, and wrong. It is asked twice, because a wrong command is worse than none: what it picks, and
 * whether that is really it. When it is not what the words say, or another one is about as likely, the
 * person decides.
 */

/** What the model reads of a ready-made command. */
export interface PresetChoice {
  id: string;
  aliases: string[];
  description: string;
  /** How much the words point to it. */
  score: number;
}

const PICK = (choices: PresetChoice[]): string => `A streamer asks for something for their chat. These commands are already made:
${choices.map(({ id, aliases, description }) => `${id} (${aliases.map((alias) => `!${alias}`).join(' ')}): ${description}`).join('\n')}

Which one does what they ask for? The name they give it does not matter: what counts is what it does. Opposites are different: turning on is not turning off, giving is not removing. If they ask for several things, the one that does one of them.
Answer none when they ask a question, change or remove a command, say the text it must write, or want something else.
"make !title" -> title
"!abc to see how long I have been live" -> uptime
"!uptime that says hello" -> none
"delete !uptime" -> none
"!uptime and a !dice" -> uptime
Only the name or none, nothing else.`;

const VERIFY = `A streamer asked for something for their chat, and there is a command already made. Is it what they asked for, or one of the things they asked for? Answer yes or no.
Wording does not matter: the game is the category of the stream, "I", "my" and "me" are the streamer and their channel, and who uses the command types who or what it is for.
Asked: !game so my mods change the game. Command: Changes the stream category. -> yes
Asked: I want to silence people. Command: Times someone out for the seconds you say. -> yes
Asked: a command that says how many follow me, and a !hi. Command: Shows how many followers the channel has. -> yes
Asked: take the VIP away. Command: Gives someone VIP. -> no
Asked: how long I have followed. Command: Shows how long someone else has followed the channel. -> no
Asked: !title that says the title of my book. Command: Changes the stream title. -> no
Asked: !raid that says RAID RAID. Command: Raids another channel. -> no
Asked: how does !title work. Command: Changes the stream title. -> no
Asked: ban by itself who insults. Command: Bans someone from the chat. -> no`;

/** A ready-made command the panel offers with a message, fitted to the commands of the channel (aiHelperPresetSchema in the contracts). */
export interface AiHelperPreset {
  id: string;
  /** The part of the message it may be what is asked in. */
  part: string;
  command: ChatCommandChanges;
  subcommands: ChatCommandChanges[];
  note: string;
  score: number;
  exact: boolean;
  whole: boolean;
  saved: boolean;
}

/** Another choice with this part of the score of the first may be the right one too. */
const RIVAL_SCORE = 0.6;

type Ask = (system: string, user: string) => Promise<string>;

const lastLine = (text: string): string => text.trim().split('\n').slice(-1)[0];

/**
 * The choice that does what the message asks for, and whether it is sure; undefined when none does.
 * `choices` has the likeliest first, by its words: what the model picks is sure only when it is that one,
 * and it is not one of two that would do.
 */
export const choosePreset = async <T extends PresetChoice>(ask: Ask, text: string, choices: T[]): Promise<{ choice: T; sure: boolean } | undefined> => {
  const isIt = async ({ description }: T): Promise<boolean> => (
    /^\W*yes\b/i.test(lastLine(await ask(VERIFY, `Asked: ${text}. Command: ${description} ->`)))
  );
  const [likeliest, rival] = choices;
  const picked = lastLine(await ask(PICK(choices), text)).split(',')[0].toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const choice = choices.find(({ id }) => id === picked) ?? choices.find(({ aliases }) => aliases.includes(picked));
  if (!choice) return await isIt(likeliest) ? { choice: likeliest, sure: false } : undefined;
  const isChoice = await isIt(choice);
  if (choice !== likeliest) return { choice: isChoice ? choice : likeliest, sure: false };
  const hasRival = isChoice && !!rival && rival.score >= likeliest.score * RIVAL_SCORE && await isIt(rival);
  return { choice, sure: isChoice && !hasRival };
};

/**
 * What using a ready-made command changes: the command, and the subcommands it calls that are not there
 * yet. When its name is another command's, it replaces that one.
 */
export const presetChanges = (commands: CommandService, channelId: number, { id, command, subcommands }: AiHelperPreset): { main: AiHelperChange; subcommands: AiHelperChange[] } => {
  const create = (body: ChatCommandChanges): AiHelperChange => {
    const item = { kind: 'command' as const, name: body.aliases[0] };
    return {
      item,
      change: 'create',
      command: {
        aliases: body.aliases, definition: body.definition, description: body.description ?? '',
        allowedRoles: (body.allowedRoles ?? ['BASIC']) as UserRole[], isSubcommand: body.isSubcommand ?? false,
      },
      apply: async () => {
        await commands.addCommand(channelId, body.aliases, body.definition, body.description, body.allowedRoles, body.isSubcommand);
        return { ...item, action: 'created' };
      },
    };
  };
  const replace = (owner: ChatCommand, body: ChatCommandChanges): AiHelperChange => {
    const item = { kind: 'command' as const, name: owner.aliases[0] };
    return {
      item,
      change: 'replace',
      apply: async () => {
        await commands.updateCommand(channelId, owner.aliases[0], body);
        return { ...item, action: 'updated' };
      },
    };
  };
  const owner = commands.getCommand(channelId, command.aliases[0]);
  const free = command.aliases.filter((alias) => !commands.getCommand(channelId, alias));
  const body = { ...command, aliases: [...owner?.aliases ?? [], ...free] };
  // Checked before anyone is asked: the person could not fix it.
  for (const each of [body, ...subcommands]) commands.checkCommand(each);
  return {
    main: { ...(owner ? replace(owner, body) : create(body)), preset: id },
    subcommands: subcommands.filter(({ aliases }) => !commands.getCommand(channelId, aliases[0])).map(create),
  };
};

const parse = (rawArguments: string): Record<string, unknown> => {
  try {
    return Object(JSON.parse(rawArguments)) as Record<string, unknown>;
  } catch {
    // The tool says what is wrong with them.
    return {};
  }
};
const aliasesOf = (rawArguments: string): string[] => {
  const { aliases } = parse(rawArguments);
  return Array.isArray(aliases) ? aliases.map((alias) => String(alias).trim().toLowerCase().replace(/^!/, '')) : [];
};

/** Whether a save_command is about that ready-made command. */
export const writesPreset = ({ command }: AiHelperPreset, rawArguments: string): boolean => (
  aliasesOf(rawArguments).some((alias) => command.aliases.includes(alias))
);

/**
 * The ready-made command the model is writing by itself: it said that none was what is asked, and then gave
 * its own command the name of one. Not when the person chose that name: it may be for something else.
 */
export const findTwin = (presets: AiHelperPreset[], ready: AiHelperPreset[], rawArguments: string, text: string): AiHelperPreset | undefined => {
  const named = new Set([...text.toLowerCase().matchAll(/!([a-z0-9_]+)/g)].map(([, alias]) => alias));
  return presets.find((preset) => (
    !preset.saved && !ready.includes(preset) && writesPreset(preset, rawArguments) && !preset.command.aliases.some((alias) => named.has(alias))
  ));
};

const ASKS_WHO = /\b(?:mods?|moderadores|moderators|vips?|subs?|suscri\w*|subscri\w*|todos|everyone|streamer)\b/i;
const ASKS_COOLDOWN = /\d|\b(?:cooldown|espera|wait)\b/i;

/**
 * What a save_command may change of a ready-made command, as its arguments: who uses it and its cooldown,
 * when the person spoke of that. Models send the whole command again, with a text of their own.
 */
export const changeOfPreset = ({ command }: AiHelperPreset, rawArguments: string, text: string): string | undefined => {
  if (aliasesOf(rawArguments).some((alias) => !command.aliases.includes(alias))) return undefined;
  const { allowedRoles, cooldownSeconds } = parse(rawArguments);
  const change = {
    ...(allowedRoles !== undefined && ASKS_WHO.test(text) ? { allowedRoles } : {}),
    ...(cooldownSeconds !== undefined && ASKS_COOLDOWN.test(text) ? { cooldownSeconds } : {}),
  };
  return Object.keys(change).length ? JSON.stringify({ aliases: [command.aliases[0]], ...change }) : undefined;
};
