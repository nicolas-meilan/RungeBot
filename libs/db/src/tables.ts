import type { MusicProviderId } from '@runge-bot/core/domain/music';
import type { Generated } from 'kysely';

/**
 * Kysely types of the tables, as the latest migration leaves them. Written by hand: keep them in step
 * with the migrations.
 * Generated<T> marks columns the database fills (autoincrement IDs and DEFAULT values). Booleans are
 * INTEGER 0/1.
 */

export interface UserTable {
  id: Generated<number>;
  twitch_id: string;
  username: string;
  twitch_username: string;
  /** 0 while the account keeps the generic username it got when it was created. */
  username_chosen: Generated<number>;
  public_id: string;
  /** Random ID of the account in telemetry (a UUID): never derived from Twitch, never shown. */
  telemetry_id: string;
  /** Version of the terms the account accepted (their date), or null until it accepts them. */
  terms_accepted_version: string | null;
  /** 1 while the account shares anonymous statistics of its channel (the default), 0 after turning it off. */
  share_stats: Generated<number>;
}

/** The installation: a single row (id 1) with its random telemetry ID. */
export interface InstallationTable {
  id: number;
  telemetry_id: string;
  created_at: number;
  /** When the last daily heartbeat was sent (ms), or null before the first. */
  last_heartbeat_at: number | null;
}

/** A channel's usage counter since the last heartbeat (by account ID and counter name). */
export interface TelemetryCounterTable {
  user_id: number;
  name: string;
  count: number;
}

export interface BotTable {
  id: Generated<number>;
  user_id: number;
}

export interface ChatPermissionRoleTable {
  id: Generated<number>;
  role_key: string;
  description: string;
  sort_order: number;
}

export interface ChatPermissionRoleAliasTable {
  alias: string;
  role_id: number;
}

export interface ChatBuiltinCommandPermissionTable {
  alias: string;
  required_role_id: number;
}

export interface ChatCommandValueTable {
  id: Generated<number>;
  value: string;
  description: string;
  is_subcommand: Generated<number>;
  /** What {COUNTER} shows; it goes up each time the command runs with it. */
  counter: Generated<number>;
}

/** The roles that can run a command, each on its own; none means only the broadcaster. */
export interface ChatCommandRoleTable {
  chat_command_value_id: number;
  role_id: number;
}

export interface ChatCommandAliasTable {
  user_id: number;
  alias: string;
  chat_command_value_id: number;
}

export interface ChatCommandDefaultValueTable {
  chat_command_value_id: number;
  lookup_value: string;
  target_field: string;
  values_json: string;
}

export interface ChatChannelSettingsTable {
  user_id: number;
  bot_id: number | null;
  allow_mod_admin_commands: number | null;
  ai_url: string | null;
  ai_helper_enabled: number | null;
  ai_chat_enabled: number | null;
  ai_chat_language: string | null;
  ai_model: string | null;
  ai_memory_messages: number | null;
  ai_cooldown_seconds: number | null;
  ai_trigger: string | null;
  allow_mod_panel: number | null;
}

/** Whether the bot runs a channel (one row per channel, created with it). */
export interface ChannelStateTable {
  user_id: number;
  /** The last stream.online or panel use of the channel (ms). */
  last_active_at: number;
  /** When the channel was paused; NULL while it runs. */
  paused_at: number | null;
  pause_reason: 'manual' | 'inactive' | null;
}

export interface OverlayTable {
  id: Generated<number>;
  user_id: number;
  token: string;
  width: Generated<number>;
  height: Generated<number>;
  /** 1 once a page of the overlay connected. */
  used: Generated<number>;
}

export interface OverlayTriggerTable {
  id: Generated<number>;
  overlay_id: number;
  source_type: 'command' | 'builtin' | 'eventsub' | 'powerup';
  chat_command_value_id: number | null;
  builtin_command: string | null;
  event_key: string | null;
  enabled: Generated<number>;
  /** NULL: no cooldown. */
  cooldown_seconds: number | null;
  /** 1: its alerts wait for the other queued ones. NULL: they show at once. */
  queued: number | null;
}

export interface OverlayElementTable {
  id: Generated<number>;
  overlay_trigger_id: number;
  position: number;
  type: 'media' | 'html' | 'iframe' | 'text';
  duration_seconds: Generated<number>;
  delay_seconds: Generated<number>;
  config_json: Generated<string>;
  asset_id: number | null;
}

export interface OverlayAssetTable {
  id: Generated<number>;
  overlay_id: number;
  storage_key: string;
  sha256: string;
  original_name: string;
  media_type: string;
  size_bytes: number;
  created_at: number;
}

export interface UserVariableTable {
  user_id: number;
  name: string;
  value: string;
}

export interface ChatEventTable {
  user_id: number;
  source_type: string;
  event_key: string;
  action: string;
  description: Generated<string>;
  /** What it posts in Discord, as JSON; NULL when nothing. */
  discord: string | null;
  /** NULL: no wait. */
  cooldown_seconds: Generated<number | null>;
  last_run_at: Generated<number | null>;
}

export interface DiscordChannelTable {
  id: Generated<number>;
  user_id: number;
  name: string;
  /** Encrypted. */
  webhook: string;
}

export interface DiscordSettingsTable {
  user_id: number;
  share_summary: Generated<number>;
  language: 'en' | 'es' | null;
  summary_channel: number | null;
  share_winners: number;
  share_quiet: Generated<number>;
  winner_message: string | null;
  summary_message: string | null;
  winner_channel: number | null;
  shared_stream: number | null;
}

export interface ChatReactionTable {
  id: Generated<number>;
  user_id: number;
  action: string;
  description: Generated<string>;
  cooldown_seconds: Generated<number>;
}

/** The phrases that fire a reaction, lowercase: each one fires one reaction of the channel. */
export interface ChatReactionPhraseTable {
  user_id: number;
  phrase: string;
  chat_reaction_id: number;
  position: number;
}

export interface ChatTimerTable {
  user_id: number;
  name: string;
  interval_minutes: number;
  min_chat_lines: Generated<number>;
  action: string;
  description: Generated<string>;
}

export interface ChatListTable {
  id: Generated<number>;
  user_id: number;
  name: string;
  is_available: Generated<number>;
  created_at: number;
  expire_after_minutes: number | null;
  on_expire_action: string | null;
}

export interface ChatListItemTable {
  id: Generated<number>;
  list_id: number;
  position: number;
  data_json: string;
  created_at: number;
}

/** Song requests of a channel; without a row, music is off and everything has its default. */
export interface MusicSettingsTable {
  user_id: number;
  enabled: Generated<number>;
  video_visible: Generated<number>;
  x: Generated<number>;
  y: Generated<number>;
  width: Generated<number>;
  height: Generated<number>;
  volume: Generated<number>;
  paused: Generated<number>;
  queue_limit: Generated<number>;
  user_limit: Generated<number>;
  max_duration_seconds: number | null;
  playlist_enabled: Generated<number>;
  playlist_only: Generated<number>;
  separate_source: Generated<number>;
  cooldown_seconds: Generated<number>;
}

/** The roles without the limit of songs per person; none means only the broadcaster. */
export interface MusicExemptRoleTable {
  user_id: number;
  role_id: number;
}

/** The channel's own API key of a provider of songs, encrypted. */
export interface MusicProviderKeyTable {
  user_id: number;
  provider: MusicProviderId;
  api_key: string;
}

/** A music command the channel changed; the rest keep their defaults. */
export interface MusicCommandTable {
  user_id: number;
  command: string;
  enabled: Generated<number>;
}

/** The roles that can run a changed music command; none means only the broadcaster. */
export interface MusicCommandRoleTable {
  user_id: number;
  command: string;
  role_id: number;
}

/** The songs of a channel in order: the first one is playing. One without a requester came from the playlist. */
export interface MusicQueueItemTable {
  id: number;
  user_id: number;
  position: number;
  provider: MusicProviderId;
  track_id: string;
  title: string;
  artist: string;
  requester_twitch_id: string | null;
  requester_name: string | null;
  created_at: number;
}

export interface MusicPlaylistItemTable {
  id: Generated<number>;
  user_id: number;
  position: number;
  provider: MusicProviderId;
  track_id: string;
  title: string;
  artist: string;
}

/** A giveaway of a channel. The one without `ended_at` is the current one. */
export interface GiveawayTable {
  id: Generated<number>;
  user_id: number;
  prize: string;
  command: string;
  /** JSON array of role keys, as the ones of a command. */
  allowed_roles: string;
  language: 'es' | 'en';
  battle_id: string | null;
  battle_url: string | null;
  cry_seconds: number;
  /** What was chosen; `fight_seconds` is what the last fight lasts. */
  duration_seconds: Generated<number>;
  phase: 'open' | 'closed' | 'fight' | 'cry' | 'won' | 'lost';
  phase_at: number;
  fought_at: Generated<number>;
  round: Generated<number>;
  fight_seconds: Generated<number>;
  finalist_id: number | null;
  fallen_id: number | null;
  cry: string | null;
  /** Who won and how many they were: what stays when its people are forgotten. */
  winner_name: string | null;
  people: Generated<number>;
  created_at: number;
  ended_at: number | null;
}

/** Whoever joined a giveaway. */
export interface GiveawayEntryTable {
  id: Generated<number>;
  giveaway_id: number;
  twitch_id: string;
  name: string;
  color: string | null;
  /** Null until it is asked for; empty when they have none. */
  avatar_url: string | null;
  /** Where the draw put them; the finalist is 0. */
  place: number | null;
  /** Did not write as the finalist: the rematches are without them. */
  fallen: Generated<number>;
  joined_at: number;
}

/** The last stream of a channel: live while `ended_at` is null. */
export interface StreamSummaryTable {
  user_id: number;
  started_at: number;
  /** What Twitch says for the latest connection of this stream. */
  twitch_started_at: number;
  seen_at: number;
  ended_at: number | null;
  followers: Generated<number>;
  subs: Generated<number>;
  raids: Generated<number>;
  top_raid_viewers: Generated<number>;
  top_raid_id: string | null;
  top_raid_name: string | null;
}

/** The summaries of the streams before the last one, as JSON. */
export interface StreamSummaryHistoryTable {
  user_id: number;
  started_at: number;
  data_json: string;
}

export interface StreamSummaryViewerTable {
  user_id: number;
  twitch_id: string;
  name: string;
  messages: Generated<number>;
  songs: Generated<number>;
}

export interface OauthTokensTable {
  user_id: number;
  access_token: string;
  refresh_token: string;
}

export interface PanelSessionTable {
  /** SHA-256 (base64url) of the session ID in the cookie. */
  id_hash: string;
  user_id: number;
  /** JSON array of Twitch IDs. */
  moderated_twitch_ids: string;
  moderation_checked_at: number;
  last_seen_at: number;
  expires_at: number;
}

export interface Tables {
  user: UserTable;
  bot: BotTable;
  chat_permission_role: ChatPermissionRoleTable;
  chat_permission_role_alias: ChatPermissionRoleAliasTable;
  chat_builtin_command_permission: ChatBuiltinCommandPermissionTable;
  chat_command_value: ChatCommandValueTable;
  chat_command_alias: ChatCommandAliasTable;
  chat_command_role: ChatCommandRoleTable;
  chat_command_default_value: ChatCommandDefaultValueTable;
  chat_channel_settings: ChatChannelSettingsTable;
  channel_state: ChannelStateTable;
  overlay: OverlayTable;
  overlay_trigger: OverlayTriggerTable;
  overlay_element: OverlayElementTable;
  overlay_asset: OverlayAssetTable;
  user_variable: UserVariableTable;
  chat_event: ChatEventTable;
  discord_channel: DiscordChannelTable;
  discord_settings: DiscordSettingsTable;
  chat_reaction: ChatReactionTable;
  chat_reaction_phrase: ChatReactionPhraseTable;
  chat_timer: ChatTimerTable;
  chat_list: ChatListTable;
  chat_list_item: ChatListItemTable;
  music_settings: MusicSettingsTable;
  music_provider_key: MusicProviderKeyTable;
  music_command: MusicCommandTable;
  music_command_role: MusicCommandRoleTable;
  music_exempt_role: MusicExemptRoleTable;
  music_queue_item: MusicQueueItemTable;
  music_playlist_item: MusicPlaylistItemTable;
  giveaway: GiveawayTable;
  giveaway_entry: GiveawayEntryTable;
  stream_summary: StreamSummaryTable;
  stream_summary_viewer: StreamSummaryViewerTable;
  stream_summary_history: StreamSummaryHistoryTable;
  oauth_tokens: OauthTokensTable;
  panel_session: PanelSessionTable;
  installation: InstallationTable;
  telemetry_counter: TelemetryCounterTable;
}
