import { discordSchema } from '@runge-bot/contracts/discord';
import { commandSchema, eventSchema, reactionSchema, timerSchema, type Command, type CreateCommand, type Event, type Reaction } from '@runge-bot/contracts/channels';
import { overlayCatalogSchema, overlaySettingsSchema, overlayTriggerSchema, type OverlayCatalogItem } from '@runge-bot/contracts/overlay';
import { z } from 'zod';
import type { Language } from '../i18n';
import { useDiscord } from '../content/discord/useDiscord';
import i18n from '../i18n';
import { fitSubcommands, twitchPreset } from '../content/commands/twitchPresets';
import { EVENT_PRESET_KEYS, eventPresetAction, type EventPresetKey } from '../content/events/eventPresets';
import { eventListSchema } from '../content/events/events';
import { firstCreateAction, firstReactionPhrases } from '../content/FirstCreateGuide';
import { listListSchema } from '../content/lists/lists';
import { BASE_ALERT_EVENTS, baseAlertMessage, baseAlertTrigger, newClipTrigger, type BaseAlertEvent } from '../content/overlay/baseAlerts';
import { parsePhrases } from '../content/reactions/phrases';
import { reactionListSchema } from '../content/reactions/ReactionsPage';
import { channelPath, useChannelQuery, useChannelWrite } from '../content/resources';

/*
 * What a channel can add with a click: ready-made commands (the panel's Twitch presets), what the bot says
 * for an event (eventPresets.ts), on-screen alerts (the base alerts), and a reaction that greets. The
 * first-run pack offers some of them; the home offers the rest, one by one, while the channel lacks them.
 */

/** The Twitch presets the home and the first-run pack offer, by ID (twitchPresets.ts). */
export const COMMAND_IDEAS = [
  'followage', 'uptime', 'clip', 'shoutout', 'title', 'category', 'followers', 'account-age', 'top-clip', 'last-vod', 'viewers', 'playing', 'dice', 'lurk',
] as const;

export type Idea =
  | { kind: 'command'; id: typeof COMMAND_IDEAS[number] }
  | { kind: 'event'; id: EventPresetKey }
  | { kind: 'alert'; id: BaseAlertEvent | 'clip' }
  | { kind: 'reaction'; id: 'greeting' }
  | { kind: 'discord'; id: 'start' | 'summary' };

export const ideaKey = ({ kind, id }: Idea): string => `${kind}:${id}`;

/** The most useful first, mixing kinds; the rest follow in an order that changes once a day. */
const FIRST: Idea[] = [
  { kind: 'event', id: 'onfollow' }, { kind: 'command', id: 'followage' }, { kind: 'alert', id: 'onfollow' },
  { kind: 'reaction', id: 'greeting' }, { kind: 'event', id: 'onsub' }, { kind: 'command', id: 'uptime' }, { kind: 'alert', id: 'onsub' },
  { kind: 'discord', id: 'start' }, { kind: 'discord', id: 'summary' },
  { kind: 'event', id: 'onraid' }, { kind: 'command', id: 'clip' }, { kind: 'alert', id: 'onraid' },
];

const ALL_IDEAS: Idea[] = [
  ...COMMAND_IDEAS.map((id) => ({ kind: 'command', id }) as const),
  // Nobody is left to read it once the stream ended: its preset stays in Events, but it is not suggested.
  ...EVENT_PRESET_KEYS.filter((id) => id !== 'onstreamoffline').map((id) => ({ kind: 'event', id }) as const),
  ...BASE_ALERT_EVENTS.map((id) => ({ kind: 'alert', id }) as const),
  { kind: 'alert', id: 'clip' },
  { kind: 'reaction', id: 'greeting' },
  { kind: 'discord', id: 'start' },
  { kind: 'discord', id: 'summary' },
];

/** A small seeded generator (mulberry32): the same seed gives the same order. */
const seededRandom = (seed: number) => () => {
  let value = (seed += 0x6d2b79f5);
  value = Math.imul(value ^ (value >>> 15), value | 1);
  value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
  return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
};

const seedOf = (text: string): number => [...text].reduce((hash, character) => Math.imul(hash ^ character.charCodeAt(0), 16777619), 2166136261);

/** Every idea in the order the home shows them: FIRST, then the rest shuffled with `seed` (the channel and the day). */
export const orderedIdeas = (seed: string): Idea[] => {
  const first = new Set(FIRST.map(ideaKey));
  const rest = ALL_IDEAS.filter((idea) => !first.has(ideaKey(idea)));
  const random = seededRandom(seedOf(seed));
  for (let index = rest.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [rest[index], rest[other]] = [rest[other]!, rest[index]!];
  }
  return [...FIRST, ...rest];
};

/** Whether a command with one of these aliases exists (aliases compare without capitals). */
export const hasCommand = (stored: Command[], { aliases }: Pick<CreateCommand, 'aliases'>): boolean => (
  aliases.some((alias) => stored.some((command) => command.aliases.some((existing) => existing.toLowerCase() === alias.toLowerCase())))
);

/** Whether the channel says something for this event. */
export const hasEvent = (stored: Event[], key: string): boolean => (
  stored.some((event) => event.sourceType === 'eventsub' && event.eventKey === key && event.action.length > 0)
);

/** Whether a reaction already answers one of the greetings, in either language: a phrase belongs to one reaction. */
const hasGreeting = (stored: Reaction[]): boolean => {
  const greetings = new Set((['en', 'es'] as const).flatMap((language) => parsePhrases(firstReactionPhrases(language))));
  return stored.some(({ phrases }) => phrases.some((phrase) => greetings.has(phrase.toLowerCase())));
};

/** The Twitch events that already show something on screen. */
export const alertEvents = (catalog: OverlayCatalogItem[]): Set<string> => new Set(catalog.flatMap(({ trigger, configured }) => (
  configured && 'eventKey' in trigger && trigger.sourceType === 'eventsub' ? [trigger.eventKey] : []
)));

/** The channel's !clip, if it makes the clip itself: its alert shows the one that Twitch answers with. */
const clipCommand = (stored: Command[]): Command | undefined => stored.find(({ aliases, definition }) => (
  aliases.some((alias) => alias.toLowerCase() === 'clip') && definition.request?.method === 'POST' && String(definition.request.url).includes('/helix/clips?')
));

/** The commands to create for a Twitch preset: its subcommands the channel lacks (fitted to its names), then itself. */
export const presetCommands = (language: Language, id: string, stored: Command[]): CreateCommand[] => {
  const { command, subcommands } = fitSubcommands(twitchPreset(language, id), stored);
  return [...subcommands.filter((subcommand) => !hasCommand(stored, subcommand)), command];
};

const commandListSchema = z.array(commandSchema);
const timerListSchema = z.array(timerSchema);

/**
 * What the channel has, for the ideas and the first-run pack, and how to add each idea. Alerts need the
 * overlay, which only the broadcaster can read.
 */
export const useChannelIdeas = (channelId: string, broadcaster: boolean) => {
  const commands = useChannelQuery(channelId, 'commands', channelPath(channelId, 'commands'), commandListSchema);
  const events = useChannelQuery(channelId, 'events', channelPath(channelId, 'events'), eventListSchema);
  const reactions = useChannelQuery(channelId, 'reactions', channelPath(channelId, 'reactions'), reactionListSchema);
  const overlayPath = channelPath(channelId, 'overlay');
  const catalog = useChannelQuery(channelId, 'overlay', `${overlayPath}/catalog`, overlayCatalogSchema, { enabled: broadcaster });
  const canvas = useChannelQuery(channelId, 'overlay', `${overlayPath}/settings`, overlaySettingsSchema, { enabled: broadcaster });
  const discord = useDiscord(channelId, broadcaster);
  const saveDiscord = useChannelWrite(channelId, 'discord', discordSchema);
  const saveCommand = useChannelWrite(channelId, 'commands', commandSchema);
  const saveEvent = useChannelWrite(channelId, 'events', eventSchema);
  const saveReaction = useChannelWrite(channelId, 'reactions', reactionSchema);
  const saveAlert = useChannelWrite(channelId, 'overlay', overlayTriggerSchema);
  const loaded = commands.isSuccess && events.isSuccess && reactions.isSuccess && (!broadcaster || (catalog.isSuccess && canvas.isSuccess && discord.isSuccess));
  const alerts = alertEvents(catalog.data ?? []);

  const has = (idea: Idea): boolean => {
    if (idea.kind === 'command') return hasCommand(commands.data ?? [], twitchPreset('en', idea.id).command) || hasCommand(commands.data ?? [], twitchPreset('es', idea.id).command);
    if (idea.kind === 'event') return hasEvent(events.data ?? [], idea.id);
    if (idea.kind === 'reaction') return hasGreeting(reactions.data ?? []);
    if (idea.kind === 'discord') {
      return idea.id === 'summary' ? !!discord.data?.shareSummary : !!events.data?.some((event) => event.eventKey === 'onstreamonline' && event.discord);
    }
    if (idea.id !== 'clip') return alerts.has(idea.id);
    // Without the command there is nothing to show yet, so its alert is not offered.
    const command = clipCommand(commands.data ?? []);
    return !command || !!catalog.data?.some(({ trigger, configured }) => configured && 'commandId' in trigger && trigger.commandId === command.id);
  };

  /**
   * Adds an idea. `stored`: the channel's commands, when several are added in a row before the list reloads
   * (presets that call the same subcommand create it once). Returns the commands it created.
   */
  const add = async (idea: Idea, language: Language, stored: Command[] = commands.data ?? []): Promise<Command[]> => {
    const created: Command[] = [];
    if (idea.kind === 'command') {
      for (const command of presetCommands(language, idea.id, stored)) {
        created.push(await saveCommand.mutateAsync({ path: channelPath(channelId, 'commands'), method: 'POST', body: command }));
      }
    } else if (idea.kind === 'event') {
      await saveEvent.mutateAsync({ path: channelPath(channelId, 'events', 'eventsub', idea.id), method: 'PUT', body: { action: eventPresetAction(language, idea.id) } });
    } else if (idea.kind === 'discord') {
      if (idea.id === 'summary') await saveDiscord.mutateAsync({ path: channelPath(channelId, 'discord'), method: 'PUT', body: { shareSummary: true } });
      else {
        const start = events.data?.find((event) => event.eventKey === 'onstreamonline');
        const action = start?.action ?? '';
        await saveEvent.mutateAsync({
          path: channelPath(channelId, 'events', 'eventsub', 'onstreamonline'), method: 'PUT',
          // 15 minutes: coming back from a cut does not announce the stream again.
          body: { action, discord: { message: i18n.t('discord.startMessage', { lng: discord.data?.language ?? language }) }, cooldownSeconds: start?.cooldownSeconds ?? 900 },
        });
      }
    } else if (idea.kind === 'reaction') {
      const body = { phrases: parsePhrases(firstReactionPhrases(language)), action: firstCreateAction('reactions', language) };
      await saveReaction.mutateAsync({ path: channelPath(channelId, 'reactions'), method: 'POST', body });
    } else {
      let trigger;
      if (idea.id === 'clip') {
        const command = clipCommand(stored);
        if (!command) throw new Error('The channel has no !clip for its alert.');
        trigger = newClipTrigger({ commandId: command.id, ...canvas.data! });
      } else trigger = baseAlertTrigger({ event: idea.id, message: baseAlertMessage(language, idea.id), withClip: true, ...canvas.data! });
      await saveAlert.mutateAsync({ path: `${overlayPath}/triggers`, method: 'PUT', body: trigger });
    }
    return created;
  };

  return {
    loaded,
    error: commands.error ?? events.error ?? reactions.error ?? catalog.error ?? canvas.error,
    commands: commands.data ?? [],
    events: events.data ?? [],
    discordConnected: !!discord.data?.channels.length,
    /** Whether the channel has any alert on screen yet. */
    hasAlerts: alerts.size > 0,
    /** The ideas this person can add: alerts only for the broadcaster. */
    available: (idea: Idea) => (broadcaster || (idea.kind !== 'alert' && idea.kind !== 'discord')) && !has(idea),
    add,
  };
};

/** Whether the channel has nothing yet: the first-run pack is for it. */
export const useEmptyChannel = (channelId: string) => {
  const commands = useChannelQuery(channelId, 'commands', channelPath(channelId, 'commands'), commandListSchema);
  const events = useChannelQuery(channelId, 'events', channelPath(channelId, 'events'), eventListSchema);
  const timers = useChannelQuery(channelId, 'timers', channelPath(channelId, 'timers'), timerListSchema);
  const lists = useChannelQuery(channelId, 'lists', channelPath(channelId, 'lists'), listListSchema);
  if (!commands.isSuccess || !events.isSuccess || !timers.isSuccess || !lists.isSuccess) return undefined;
  return commands.data.length === 0 && !events.data.some((event) => event.action.length > 0) && timers.data.length === 0 && lists.data.length === 0;
};
