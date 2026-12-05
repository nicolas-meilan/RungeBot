/** Per-channel options changed from the chat. */
export type ChannelSettings = {
  allowModAdminCommands: boolean;
};

export const DEFAULT_CHANNEL_SETTINGS: ChannelSettings = {
  allowModAdminCommands: false,
};
