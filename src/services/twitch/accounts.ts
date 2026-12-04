import { getChannelBot } from '../../db/channels';
import { getUserByUsername } from '../../db/users';
import { getBroadcasterUsername } from '../../config/activeChannel';

/**
 * Twitch identities of the broadcaster and the bot of their channel. They are stored in the database
 * ("user", bot, and chat_channel_settings.bot_id) when an OAuth token is validated, and kept here so
 * synchronous code can read them.
 */
export type TwitchAccount = {
  twitchId: string;
  twitchUsername: string;
};

let broadcasterAccount: TwitchAccount | undefined;
let botAccount: TwitchAccount | undefined;

const toAccount = ({ twitchId, twitchUsername }: TwitchAccount): TwitchAccount => ({ twitchId, twitchUsername });

export const setBroadcasterAccount = (account: TwitchAccount): void => {
  broadcasterAccount = toAccount(account);
};

export const setBotAccount = (account: TwitchAccount): void => {
  botAccount = toAccount(account);
};

/** Reloads the broadcaster and the bot of their channel from the database. */
export const loadTwitchAccounts = async (): Promise<void> => {
  const username = getBroadcasterUsername();
  const broadcaster = username ? await getUserByUsername(username) : undefined;
  broadcasterAccount = broadcaster && toAccount(broadcaster);
  const bot = username ? await getChannelBot(username) : undefined;
  botAccount = bot && toAccount(bot);
};

/** The broadcaster passed to the start command, once their account is stored. */
export const getBroadcasterAccount = (): TwitchAccount | undefined => (
  broadcasterAccount?.twitchUsername === getBroadcasterUsername() ? broadcasterAccount : undefined
);

export const getBotAccount = (): TwitchAccount | undefined => botAccount;

/** The bot's Twitch login, or an empty string before the bot account is stored. */
export const getBotUsername = (): string => botAccount?.twitchUsername || '';
