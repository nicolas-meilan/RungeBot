/** Injection token of the storage ports (`Repositories`). */
export const REPOSITORIES = Symbol('REPOSITORIES');

/** Injection token of the process' `AccountTokenStore`: the single owner of token refreshes. */
export const ACCOUNT_TOKENS = Symbol('ACCOUNT_TOKENS');

/** Injection token of the `BotControl` (only where the bot runs). */
export const BOT_CONTROL = Symbol('BOT_CONTROL');
