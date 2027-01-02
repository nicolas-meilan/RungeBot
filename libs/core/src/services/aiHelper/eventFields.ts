const CHANNEL_FIELDS = ['broadcaster_user_name', 'broadcaster_user_login', 'broadcaster_user_id'];
const USER_FIELDS = ['user_name', 'user_login', 'user_id', ...CHANNEL_FIELDS];

/** What a channel point redemption brings in {DATA...}: onpowerup, onpowerupclaim, and each reward. */
const REDEMPTION_FIELDS = [...USER_FIELDS, 'user_input', 'reward.title', 'reward.cost', 'reward.prompt', 'reward.id', 'id', 'status', 'redeemed_at'];

/**
 * What each Twitch event brings in {DATA...}, as the public guide documents it (a test keeps both equal).
 * A field that does not exist runs without an error and writes nothing, so a made-up one is rejected.
 */
const EVENT_FIELDS: Record<string, readonly string[]> = {
  onfollow: [...USER_FIELDS, 'followed_at'],
  onsub: [...USER_FIELDS, 'tier', 'is_gift', 'is_free_trial'],
  onresub: [...USER_FIELDS, 'tier', 'cumulative_months', 'streak_months', 'duration_months', 'message.text'],
  ongift: [...USER_FIELDS, 'total', 'tier', 'cumulative_total', 'is_anonymous'],
  onbits: [...USER_FIELDS, 'bits', 'message', 'is_anonymous'],
  onraid: [
    'from_broadcaster_user_name', 'from_broadcaster_user_login', 'from_broadcaster_user_id', 'viewers', 'title', 'category_name',
    'to_broadcaster_user_name', 'to_broadcaster_user_login', 'to_broadcaster_user_id',
  ],
  onchannelupdate: [...CHANNEL_FIELDS, 'title', 'category_name', 'category_id', 'language', 'content_classification_labels'],
  onstreamonline: [...CHANNEL_FIELDS, 'started_at', 'type', 'id', 'title', 'category_name'],
  onstreamoffline: [...CHANNEL_FIELDS, 'id'],
};

/** The fields of an event, or of a reward, whose key is its title. */
export const getEventFields = (eventKey: string): readonly string[] => (
  Object.prototype.hasOwnProperty.call(EVENT_FIELDS, eventKey) ? EVENT_FIELDS[eventKey] : REDEMPTION_FIELDS
);
