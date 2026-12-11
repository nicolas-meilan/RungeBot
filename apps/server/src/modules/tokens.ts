/** Injection token of the storage ports (`Repositories`). */
export const REPOSITORIES = Symbol('REPOSITORIES');

/** Injection token of the process' `AccountTokenStore`: the single owner of token refreshes. */
export const ACCOUNT_TOKENS = Symbol('ACCOUNT_TOKENS');

/** Injection token of the use cases (`Services`) over the shared repositories. */
export const SERVICES = Symbol('SERVICES');

/** Injection token of the `BotControl` (only where the bot runs). */
export const BOT_CONTROL = Symbol('BOT_CONTROL');

/** Injection token of the `OverlayAssetLibrary`: the overlay files on disk and their rows. */
export const OVERLAY_ASSETS = Symbol('OVERLAY_ASSETS');

/** Injection token of the `ServerNotices`: what the user should act on, for the process that started the server. */
export const SERVER_NOTICES = Symbol('SERVER_NOTICES');

/** Injection token of the process' `ServerTelemetry`: anonymous errors and usage, a no-op until it may send. */
export const TELEMETRY = Symbol('TELEMETRY');

/** Injection token of the process' `UsageStats`: per-channel counters and the daily heartbeats. */
export const USAGE_STATS = Symbol('USAGE_STATS');
