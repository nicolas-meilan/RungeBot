export const KEY_DELIMITER = '__';
export const STRING_PARAM = '__PARAM__';

export const COMMANDS_SEPARATOR = ' 💻 ';
export const AI_CONTEXT_LIMIT_MESSAGE = 'La consulta contiene más información de la que puedo procesar. Intentá hacer una consulta más simple o dividirla en varias partes.';
export const COMMANDS_RESPONSE_KEY = `${KEY_DELIMITER}COMMANDS${KEY_DELIMITER}`;
export const MOD_COMMANDS_RESPONSE_KEY = `${KEY_DELIMITER}MOD_COMMANDS${KEY_DELIMITER}`;
export const VIP_COMMANDS_RESPONSE_KEY = `${KEY_DELIMITER}VIP_COMMANDS${KEY_DELIMITER}`;

export const RESPONSES_KEYS = [
  COMMANDS_RESPONSE_KEY,
  MOD_COMMANDS_RESPONSE_KEY,
  VIP_COMMANDS_RESPONSE_KEY,
];

export const COMMAND_DELIMITER = '/';

export const START_STREAM_KEY = '!online';
export const VIP_KEY = '!vip';
export const ADD_COMMAND_KEY = '!addcommand';
export const ADD_EVENT_KEY = '!addevent';
export const REMOVE_EVENT_KEY = '!removeevent';
export const REMOVE_COMMAND_KEY = '!removecommand';
export const ADD_COMMAND_DESCRIPTION_KEY = '!addcommanddescription';
export const ADD_COMMAND_DEFAULT_VALUE_KEY = '!addcommanddefaultvalue';
export const REMOVE_DEFAULT_VALUE_KEY = '!removedefaultvalue';
export const ADD_LIST_KEY = '!addlist';
export const REMOVE_LIST_KEY = '!removelist';
export const ADD_LIST_ITEM_KEY = '!addlistitem';
export const REMOVE_LIST_ITEM_KEY = '!removelistitem';
export const UPDATE_LIST_ITEM_KEY = '!updatelistitem';
export const CLEAN_LIST_KEY = '!cleanlist';
export const LIST_ON_KEY = '!liston';
export const LIST_OFF_KEY = '!listoff';
export const HELP_COMMAND = '!help';
export const SHOW_COMMAND_SYNTAX_KEY = '!showcommandsintax';
export const COMMANDS_KEY = '!comandos';
export const MOD_COMMANDS_KEY = '!comandosmod';
export const VIP_COMMANDS_KEY = '!comandosvip';

export const BROADCASTER_MESSAGES_CONFIG = [
  START_STREAM_KEY,
  VIP_KEY,
  ADD_COMMAND_KEY,
  ADD_EVENT_KEY,
  REMOVE_EVENT_KEY,
  REMOVE_COMMAND_KEY,
  ADD_COMMAND_DESCRIPTION_KEY,
  ADD_COMMAND_DEFAULT_VALUE_KEY,
  REMOVE_DEFAULT_VALUE_KEY,
  ADD_LIST_KEY,
  REMOVE_LIST_KEY,
  ADD_LIST_ITEM_KEY,
  REMOVE_LIST_ITEM_KEY,
  UPDATE_LIST_ITEM_KEY,
];

export const BOT_MESSAGES_CONFIG = [
  START_STREAM_KEY,
];

export const TTS_KEY = '!tts';

export const USERS_ACTIONS_CONFIG = [
  HELP_COMMAND,
  SHOW_COMMAND_SYNTAX_KEY,
  COMMANDS_KEY,
  MOD_COMMANDS_KEY,
  VIP_COMMANDS_KEY,
];

export const VIP_ACTIONS_CONFIG: string[] = [];

export const MODS_ACTIONS_CONFIG = [
  CLEAN_LIST_KEY,
  LIST_ON_KEY,
  LIST_OFF_KEY,
];

export const FOLLOW_SPAM_MESSAGES = [
  '🎮 ¡Gracias por coparte con el stream! 🔔 Mandale follow así no te perdés nada. 💜 Si te pinta, suscribite y bancá el canal. 🔥 También estoy en TikTok, Kick y YouTube: tiktok.com/@rungekutta93 | kick.com/rungekutta93 | youtube.com/@rungekutta93',
  '🎮 ¡Bienvenido/a al directo! 🔔 Tirame un follow para no perderte lo que se viene. 💜 ¿Te gusta la onda? Suscribite y formá parte. 🔥 Además, estoy en TikTok, Kick y YouTube: tiktok.com/@rungekutta93 | kick.com/rungekutta93 | youtube.com/@rungekutta93',
  '🔥 ¡Gracias por sumarte al stream! 💜 Tu apoyo vale un montón. Dale follow y, si te copa, suscribite. 🎮 ¿Sabías que también hago contenido en TikTok, Kick y YouTube? ¡Seguime!: tiktok.com/@rungekutta93 | kick.com/rungekutta93 | youtube.com/@rungekutta93',
  '🔔 ¡No te colgués! 🎮 Mandale follow para no perderte los streams. 💜 Si te gusta el contenido, suscribite y bancá el canal. 🔥 También hago streams en TikTok y estoy en Kick y YouTube: tiktok.com/@rungekutta93 | kick.com/rungekutta93 | youtube.com/@rungekutta93',
];

export const PRIME_SPAM_MESSAGES = [
  '💜 ¿Tenés Amazon Prime? 🎁 ¡Con Prime Gaming te podés suscribir GRATIS a este canal todos los meses! ✨ ¡Aprovechá y bancá el contenido que te copa!',
  '📦 ¿Sos Prime? 💜 ¡Prime Gaming te da una sub gratis al mes! ✨ Mandala acá y sumate a la banda. ¡Es un golazo!',
  '🎮 ¿Conocés Prime Gaming? 💜 Si tenés Amazon Prime, tenés una sub mensual GRATIS. 🔥 Usala acá y bancá el stream. ¡Sos crack!',
  '✨ ¡Aprovechá Amazon Prime a full! 📦 Prime Gaming te regala una sub GRATIS todos los meses. 💜 Si te copa el stream, usala acá y formá parte. ¡Es fácil y gratis!',
  '💡 ¿Sabías que con Amazon Prime tenés una sub GRATIS? 🎁 Usala con Prime Gaming y bancá el contenido. 💜 ¡Sumate a la comunidad!',
];

export const ACTION_NOT_ALLOWED = 'No podés hacer eso';
export const AI_COMMAND_ERROR_MESSAGE = 'No pude ejecutar esa acción: necesito un comando válido y sus argumentos.';
export const AI_NO_RESPONSE_MESSAGE = 'Me quedé pensando en el limbo digital y no pude responder. Probá de nuevo en un toque.';
export const AI_INVALID_RESPONSE_MESSAGE = 'No pude obtener una respuesta válida. Probá de nuevo, che.';


export const START_ACTION_ERROR = `¡Eh, che! Ya estás online, no hace falta que lo digas de nuevo. 😎`;
export const START_ACTION_SUCCESS = `¡Faltan solo ${STRING_PARAM} minutos para arrancar! 🎮⏰ ¡Prepará el mate y ponete cómodo que se viene lo mejor! 🚀`;
export const STREAM_START_ALERT_LONG = `¡Falta poquito, ya estamos a full! 😎💥 ¡El stream está por arrancar, no te lo podés perder! 🔥`;
export const STREAM_START_ALERT_SHORT = '🚀 ¡Falta poquito! 🔥';

export const VIP_REQUEST_ACTION_SUCCESS = `🎉 ¡Felicitaciones @${STRING_PARAM}, ya sos VIP del canal! 🌟`;
export const VIP_REQUEST_ACTION_ERROR = `😔 @${STRING_PARAM}, hubo un problema al procesar tu solicitud de VIP. Por favor, solicitá el reembolso de tus RungeCoins. 💔`;



export const REWARD_CLAIMED = `💰 ${STRING_PARAM}1 canjeó: ${STRING_PARAM}2`;
