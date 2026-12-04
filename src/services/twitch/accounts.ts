import { getBotUser, type BotUser } from '../../db/botUser';
import { getUserByUsername } from '../../db/users';
import { getBroadcasterUsername } from '../../utils/twitchUsername';

/**
 * Twitch identities of the broadcaster and the bot. They are stored in the database ("user" and
 * bot_user) when an OAuth token is validated, and kept here so synchronous code can read them.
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

export const setBotAccount = (account: BotUser | TwitchAccount): void => {
  botAccount = toAccount(account);
};

/** Reloads both accounts from the database. */
export const loadTwitchAccounts = async (): Promise<void> => {
  const username = getBroadcasterUsername();
  const broadcaster = username ? await getUserByUsername(username) : undefined;
  broadcasterAccount = broadcaster && toAccount(broadcaster);
  const bot = await getBotUser();
  botAccount = bot && toAccount(bot);
};

/** The broadcaster passed to the start command, once their account is stored. */
export const getBroadcasterAccount = (): TwitchAccount | undefined => (
  broadcasterAccount?.twitchUsername === getBroadcasterUsername() ? broadcasterAccount : undefined
);

export const getBotAccount = (): TwitchAccount | undefined => botAccount;

/** The bot's Twitch login, or an empty string before the bot account is stored. */
export const getBotUsername = (): string => botAccount?.twitchUsername || '';
