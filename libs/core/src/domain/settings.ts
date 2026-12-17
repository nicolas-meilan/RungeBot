/** Per-channel options, changed from the chat (allowModAdminCommands), with yarn channel:config, or through the API. */
export type ChannelSettings = {
  allowModAdminCommands: boolean;
  /** Base URL of the channel's OpenAI-compatible AI server. Empty: the AI is off in the channel. */
  aiUrl: string;
  /** Whether the panel offers the AI helper, a chat that sets up the channel. Needs aiUrl, not aiChatEnabled. */
  aiHelperEnabled: boolean;
  /** Whether the AI responds to chat mentions. Other AI features can have separate settings. */
  aiChatEnabled: boolean;
  /** Language used by the AI in chat. */
  aiChatLanguage: 'en' | 'es';
  /** display_name of the model to use. Empty: the first model the server lists. */
  aiModel: string;
  /** How many messages of the conversation the AI remembers. */
  aiMemoryMessages: number;
  /** Minimum seconds between AI replies in this channel; zero disables the cooldown. */
  aiCooldownSeconds: number;
  /** Text that sends a chat message to the AI. Empty: @ plus the username of the channel's bot. */
  aiTrigger: string;
  /** Lets the channel's Twitch moderators use the panel (commands, events, timers, lists, chat messages). */
  allowModPanel: boolean;
  /** The symbol that starts the chat commands, such as ! in !commands. */
  commandPrefix: string;
};

export type ChannelSettingKey = keyof ChannelSettings;

export const DEFAULT_CHANNEL_SETTINGS: Readonly<ChannelSettings> = Object.freeze({
  allowModAdminCommands: false,
  aiUrl: '',
  aiHelperEnabled: true,
  aiChatEnabled: true,
  aiChatLanguage: 'en',
  aiModel: '',
  aiMemoryMessages: 5,
  aiCooldownSeconds: 5,
  aiTrigger: '',
  allowModPanel: false,
  commandPrefix: '!',
});

export const CHANNEL_SETTING_KEYS = Object.keys(DEFAULT_CHANNEL_SETTINGS) as ChannelSettingKey[];

export const isChannelSettingKey = (value: string): value is ChannelSettingKey => (
  (CHANNEL_SETTING_KEYS as string[]).includes(value)
);

/** The settings a channel changed; the rest use their default. */
export type StoredChannelSettings = Partial<ChannelSettings>;

/** Settings to save: a value, or null to go back to the default. */
export type ChannelSettingsChanges = { [Key in ChannelSettingKey]?: ChannelSettings[Key] | null };
