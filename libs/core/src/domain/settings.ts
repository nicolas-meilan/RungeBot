/** Per-channel options, changed from the chat (allowModAdminCommands) or with yarn channel:config. */
export type ChannelSettings = {
  allowModAdminCommands: boolean;
  /** Base URL of the channel's OpenAI-compatible AI server. Empty: the AI is off in the channel. */
  aiUrl: string;
  /** display_name of the model to use. Empty: the first model the server lists. */
  aiModel: string;
  /** How many messages of the conversation the AI remembers. */
  aiMemoryMessages: number;
  /** Text that sends a chat message to the AI. Empty: @ plus the username of the channel's bot. */
  aiTrigger: string;
};

export type ChannelSettingKey = keyof ChannelSettings;

export const DEFAULT_CHANNEL_SETTINGS: Readonly<ChannelSettings> = Object.freeze({
  allowModAdminCommands: false,
  aiUrl: '',
  aiModel: '',
  aiMemoryMessages: 10,
  aiTrigger: '',
});

export const CHANNEL_SETTING_KEYS = Object.keys(DEFAULT_CHANNEL_SETTINGS) as ChannelSettingKey[];

export const isChannelSettingKey = (value: string): value is ChannelSettingKey => (
  (CHANNEL_SETTING_KEYS as string[]).includes(value)
);

/** The settings a channel changed; the rest use their default. */
export type StoredChannelSettings = Partial<ChannelSettings>;

/** Settings to save: a value, or null to go back to the default. */
export type ChannelSettingsChanges = { [Key in ChannelSettingKey]?: ChannelSettings[Key] | null };
