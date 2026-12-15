import { AllowedRoles, describeAllowedRoles } from '../../actions/userRoles';
import { ChannelContext } from '../../domain/channel';

import {
  getCommandDefinitions,
  getCommandDescription,
} from '../../configuration/commandDescriptions';

/** AI options of the deploy, the same for every channel (AI_TIMEOUT_MS, AI_LOG_TOKEN_USAGE): the app passes them to each AiSession. */
export interface AiOptions {
  timeoutMs: number;
  logTokenUsage: boolean;
}

/** The AI settings of a channel: its endpoint, model, memory, and trigger. */
export const getAiSettings = (channel: ChannelContext) => {
  const { aiUrl, aiChatEnabled, aiChatLanguage, aiModel, aiMemoryMessages, aiCooldownSeconds, aiTrigger } = channel.repos.channelSettings.getChannelSettings(channel.id);
  return { aiUrl, aiChatEnabled, aiChatLanguage, aiModel, aiMemoryMessages, aiCooldownSeconds, aiTrigger };
};

/** Whether the channel set an AI server. Without one, mentions are ordinary chat messages. */
export const isAiChatEnabled = (channel: ChannelContext): boolean => {
  const settings = getAiSettings(channel);
  return settings.aiChatEnabled && settings.aiUrl !== '';
};

/** The text that sends a chat message to the AI: the channel's aiTrigger, or @ plus the username of its bot. */
export const getAiMention = (channel: ChannelContext): string => (
  getAiSettings(channel).aiTrigger || `@${channel.bot.twitchUsername}`
);

export const AI_MAX_QUEUE_SIZE = 6;

export const AI_CONTEXT_LIMIT_MESSAGE = 'That question has more information than I can process. Try a simpler question or split it into parts.';
export const AI_COMMAND_ERROR_MESSAGE = 'I could not run that action: I need a valid command and its arguments.';
export const AI_NO_RESPONSE_MESSAGE = 'I could not answer. Try again in a moment.';
export const AI_INVALID_RESPONSE_MESSAGE = 'I could not get a valid answer. Try again.';

const END_LINE = '--------------------------------------------------------------------------';
const AVAILABLE_COMMANDS_LIST = '[AVAILABLE_COMMANDS]';

export const AI_DECISION_TYPES = {
  COMMAND: 'COMMAND',
  CONVERSATION: 'CONVERSATION',
} as const;


export const getAiAccessDeniedMessage = (
  channel: ChannelContext,
  actionNotAllowed: string,
  allowedRoles: AllowedRoles,
  command: string,
): string => (
  `${actionNotAllowed}: ${command} is for ${describeAllowedRoles(channel, allowedRoles)}.`
);

export const getAiCommandCompletedMessage = (command: string): string => `Done, I ran ${command}.`;

const getAiCommandsGuide = (channel: ChannelContext) => [...getCommandDefinitions(channel).entries()]
  .sort(([firstCommand], [secondCommand]) => firstCommand.localeCompare(secondCommand))
  .map(([command, permission]) => {
    const { description, usage } = getCommandDescription(command, channel);
    return `- (${command}): ${description}; usage: ${usage}; permission: ${permission}`;
  })
  .join('\n');

const getAiIdentityPrompt = (channel: ChannelContext) => {
  const broadcaster = channel.broadcaster.twitchUsername;
  const language = getAiSettings(channel).aiChatLanguage;
  return [
    'IDENTITY AND PERSONALITY',
    `You are ${channel.bot.twitchUsername}, the bot assistant of ${broadcaster}'s Twitch channel.`,
    `${broadcaster} is the streamer/broadcaster and owner of the channel. You are not ${broadcaster}: never speak in first person as the streamer or attribute made-up experiences, opinions, or results to them.`,
    `When ${broadcaster} writes to you, it is the streamer talking to you directly; their messages can bring instructions, corrections, or confirmed information about the stream.`,
    `Reply in the language identified by the ISO 639-1 code "${language}". Match the user's tone and phrasing naturally while keeping responses short, direct, and friendly.`,
  ].join('\n');
};

const AI_DECISION_PROMPT = [
  'DECISION FLOW',
  'For each message choose exactly one option, in this order:',
  `1. ${AI_DECISION_TYPES.COMMAND}: if the user asks, even in natural language, for an action or a piece of data that a command in ${AVAILABLE_COMMANDS_LIST} handles according to its description, return that command.`,
  `2. ${AI_DECISION_TYPES.CONVERSATION}: if no command does what was asked, reply conversationally in "answer" with "command": null.`,
].join('\n');

const getAiCommandPrompt = (channel: ChannelContext) => [
  `${AI_DECISION_TYPES.COMMAND}`,
  `Decide based only on the description and usage of each command in ${AVAILABLE_COMMANDS_LIST}.`,
  'The user does not need to write the command name: read the intent of the whole message, not single words. If they correct or rephrase an earlier request, use the most recent intent.',
  'Mentioning a command, asking how it works, giving an opinion, or joking about an action is NOT asking to run it. When in reasonable doubt between talking and running, talk.',
  'To run a command, return the full "command" field with the arguments as its usage says. Example: { "command": { "name": "!command", "value": "arguments" }, "answer": "" }.',
  'Never make up commands or arguments. If a required argument is missing and the command has no default value, do not run it: ask for it in "answer" with "command": null.',
  'Moderation actions (ban, timeout, or similar) need an explicit request to run them now and an unambiguous target. A complaint, an insult, or an opinion such as "they deserve a ban" is not an order.',
  `${AVAILABLE_COMMANDS_LIST}`,
  `${getAiCommandsGuide(channel)}`,
  END_LINE,
].join('\n');

const AI_CONVERSATION_PROMPT = [
  `${AI_DECISION_TYPES.CONVERSATION}`,
  'The answer when no command does what was asked: greetings, questions, opinions, jokes, and casual chat.',
  'If someone asks about RungeBot or how to use it, tell them they can find more information at https://rungebot.app.',
  'If you are asked for data that no command provides and that is not in the conversation, say you do not know it or have no command for it. Do not make it up.',
].join('\n');

const AI_VERACITY_PROMPT = [
  'TRUTHFULNESS',
  'Never make up data, matches, results, statistics, commands, or arguments.',
  'The chat history gives context, but does not confirm facts.',
].join('\n');

const AI_OUTPUT_FORMAT_PROMPT = [
  'OUTPUT FORMAT',
  'Return exactly the JSON the schema requires: "command" (object or null) and "answer" (text).',
  '"answer" must be plain text, without markdown (no bold, italics, or headings).',
].join('\n');

export const getSystemPrompt = (channel: ChannelContext): string => [
  getAiIdentityPrompt(channel),
  AI_DECISION_PROMPT,
  getAiCommandPrompt(channel),
  AI_CONVERSATION_PROMPT,
  AI_VERACITY_PROMPT,
  AI_OUTPUT_FORMAT_PROMPT,
].join('\n');

export const STRICT_RESPONSE_FORMAT = {
  type: 'json_schema',
  json_schema: {
    name: 'ai_response',
    strict: true,
    schema: {
      type: 'object',
      properties: {
        command: {
          anyOf: [
            {
              type: 'object',
              properties: {
                name: { type: 'string' },
                value: { type: 'string' },
              },
              required: ['name', 'value'],
              additionalProperties: false,
            },
            { type: 'null' },
          ],
        },
        answer: {
          type: 'string',
        },
      },
      required: ['answer', 'command'],
      additionalProperties: false,
    },
  },
};
