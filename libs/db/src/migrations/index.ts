import type { Migration } from 'kysely/migration';
import { initialMigration } from './001_initial';
import { portableSchemaMigration } from './002_portable_schema';
import { channelAiSettingsMigration } from './003_channel_ai_settings';
import { channelModPanelMigration } from './004_channel_mod_panel';
import { userChosenUsernameMigration } from './005_user_chosen_username';
import { channelCommandPrefixMigration } from './006_channel_command_prefix';
import { panelSessionMigration } from './007_panel_session';
import { panelSessionAccountTokensMigration } from './008_panel_session_account_tokens';
import { publicUserIdMigration } from './009_public_user_id';
import { overlayConfigurationMigration } from './010_overlay_configuration';
import { overlayCommandIdsMigration } from './011_overlay_command_ids';
import { overlayTextActionMigration } from './012_overlay_text_action';
import { overlaySingleAssetMigration } from './013_overlay_single_asset';
import { overlayTriggerElementsMigration } from './014_overlay_trigger_elements';
import { overlayTypedTriggersMigration } from './015_overlay_typed_triggers';
import { overlayRichTextMigration } from './016_overlay_rich_text';
import { overlayTriggerCooldownMigration } from './017_overlay_trigger_cooldown';
import { channelStateMigration } from './018_channel_state';
import { telemetryMigration } from './019_telemetry';
import { userPublicIdTriggersMigration } from './020_user_public_id_triggers';
import { usageCountersMigration } from './021_usage_counters';
import { commandAllowedRolesMigration } from './022_command_allowed_roles';
import { listNamesMigration } from './023_list_names';
import { aiCooldownMigration } from './024_ai_cooldown';
import { aiChatEnabledMigration } from './025_ai_chat_enabled';
import { aiChatLanguageMigration } from './026_ai_chat_language';
import { aiHelperEnabledMigration } from './027_ai_helper_enabled';
import { chatReactionsMigration } from './028_chat_reactions';
import { dropCommandPrefixMigration } from './029_drop_command_prefix';
import { overlayTriggerQueuedMigration } from './030_overlay_trigger_queued';
import { musicMigration } from './031_music';
import { musicCooldownMigration } from './032_music_cooldown';
import { giveawaysMigration } from './033_giveaways';
import { giveawayDurationMigration } from './034_giveaway_duration';
import { commandCounterMigration } from './035_command_counter';
import { timerMinChatLinesMigration } from './036_timer_min_chat_lines';
import { streamSummaryMigration } from './037_stream_summary';
import { streamHistoryMigration } from './038_stream_history';
import { discordMigration } from './040_discord';
import { eventCooldownMigration } from './041_event_cooldown';
import { discordSummaryMessageMigration } from './042_discord_summary_message';
import { overlayUsedMigration } from './039_overlay_used';

/** Name of the migration that holds the schema from before versioned migrations. */
export const INITIAL_MIGRATION = '001_initial';

/**
 * Every migration, by name. Names sort in the order they run. Listed in code (not read from a folder)
 * so they work the same once the app is packaged.
 */
export const MIGRATIONS: Record<string, Migration> = {
  [INITIAL_MIGRATION]: initialMigration,
  '002_portable_schema': portableSchemaMigration,
  '003_channel_ai_settings': channelAiSettingsMigration,
  '004_channel_mod_panel': channelModPanelMigration,
  '005_user_chosen_username': userChosenUsernameMigration,
  '006_channel_command_prefix': channelCommandPrefixMigration,
  '007_panel_session': panelSessionMigration,
  '008_panel_session_account_tokens': panelSessionAccountTokensMigration,
  '009_public_user_id': publicUserIdMigration,
  '010_overlay_configuration': overlayConfigurationMigration,
  '011_overlay_command_ids': overlayCommandIdsMigration,
  '012_overlay_text_action': overlayTextActionMigration,
  '013_overlay_single_asset': overlaySingleAssetMigration,
  '014_overlay_trigger_elements': overlayTriggerElementsMigration,
  '015_overlay_typed_triggers': overlayTypedTriggersMigration,
  '016_overlay_rich_text': overlayRichTextMigration,
  '017_overlay_trigger_cooldown': overlayTriggerCooldownMigration,
  '018_channel_state': channelStateMigration,
  '019_telemetry': telemetryMigration,
  '020_user_public_id_triggers': userPublicIdTriggersMigration,
  '021_usage_counters': usageCountersMigration,
  '022_command_allowed_roles': commandAllowedRolesMigration,
  '023_list_names': listNamesMigration,
  '024_ai_cooldown': aiCooldownMigration,
  '025_ai_chat_enabled': aiChatEnabledMigration,
  '026_ai_chat_language': aiChatLanguageMigration,
  '027_ai_helper_enabled': aiHelperEnabledMigration,
  '028_chat_reactions': chatReactionsMigration,
  '029_drop_command_prefix': dropCommandPrefixMigration,
  '030_overlay_trigger_queued': overlayTriggerQueuedMigration,
  '031_music': musicMigration,
  '032_music_cooldown': musicCooldownMigration,
  '033_giveaways': giveawaysMigration,
  '034_giveaway_duration': giveawayDurationMigration,
  '035_command_counter': commandCounterMigration,
  '036_timer_min_chat_lines': timerMinChatLinesMigration,
  '037_stream_summary': streamSummaryMigration,
  '038_stream_history': streamHistoryMigration,
  '039_overlay_used': overlayUsedMigration,
  '040_discord': discordMigration,
  '041_event_cooldown': eventCooldownMigration,
  '042_discord_summary_message': discordSummaryMessageMigration,
};
