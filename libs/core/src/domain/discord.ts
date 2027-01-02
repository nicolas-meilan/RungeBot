/** What a command or an event posts in Discord besides the chat. Its presence turns it on. */
export type DiscordConfig = {
  /** What Discord gets, with the same variables and functions as the answer; without it, what the chat gets. */
  message?: string;
  /** One of the saved channels; without it (or when that one is gone), the first of them. */
  channelId?: number;
};

export type DiscordPost = {
  channelId?: number;
  delaySeconds: number;
  text: string;
};

/** A saved Discord channel. Its webhook address never leaves the server. */
export type DiscordChannel = { id: number; name: string };

export type DiscordSettings = {
  /** The picture of each stream is posted on its own when it ends. */
  shareSummary: boolean;
  /** The start of the last stream whose picture was posted. */
  sharedStream?: number; language?: 'en' | 'es';
  /** Where the summary goes; without it (or when that one is gone), the first channel. */
  summaryChannelId?: number;
  /** The winner of each giveaway is posted. */
  shareWinners: boolean;
  /** Whether a summary goes on its own even when too few wrote to fill the podium. */
  shareQuiet: boolean;
  /** With {WINNER}, {PRIZE}, and {PEOPLE}; without it, the bot's own. */
  winnerMessage?: string;
  winnerChannelId?: number;
};

export interface DiscordRepository {
  /** Oldest first: the first one is where posts go by default. */
  getChannels: (channelId: number) => Promise<DiscordChannel[]>;
  addChannel: (channelId: number, name: string, webhookUrl: string) => Promise<DiscordChannel>;
  removeChannel: (channelId: number, discordChannelId: number) => Promise<boolean>;
  /** The webhook of that channel, or of the first one. */
  getWebhook: (channelId: number, discordChannelId?: number) => Promise<string | undefined>;
  getSettings: (channelId: number) => Promise<DiscordSettings>;
  saveSettings: (channelId: number, settings: Partial<DiscordSettings>) => Promise<void>;
}

/** Posts in a channel's Discord. Never rejects and never makes the chat wait. */
export interface ChannelDiscord {
  post: (post: Omit<DiscordPost, 'delaySeconds'>) => void;
}
