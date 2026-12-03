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
export const ADD_TIMER_KEY = '!addtimer';
export const REMOVE_TIMER_KEY = '!removetimer';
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
export const COMMANDS_KEY = '!commands';
export const MOD_COMMANDS_KEY = '!modcommands';
export const VIP_COMMANDS_KEY = '!vipcommands';
export const SUBCOMMANDS_KEY = '!subcommands';
export const ADMIN_COMMANDS_KEY = '!admincommands';

export const ALLOW_MODS_ADMIN_COMMANDS_KEY = '!allowmodsadmincommands';

export const TTS_KEY = '!tts';

/** Built-in commands that every user can run. */
export const USERS_ACTIONS_CONFIG = [
  HELP_COMMAND,
  COMMANDS_KEY,
  MOD_COMMANDS_KEY,
  VIP_COMMANDS_KEY,
  SUBCOMMANDS_KEY,
  ADMIN_COMMANDS_KEY,
];

/**
 * Built-in commands that manage the bot. They require the broadcaster, or a moderator when the
 * broadcaster runs !allowmodsadmincommands on. That command itself always requires the broadcaster.
 */
export const ADMIN_COMMANDS_CONFIG = [
  START_STREAM_KEY,
  VIP_KEY,
  ADD_COMMAND_KEY,
  ADD_EVENT_KEY,
  REMOVE_EVENT_KEY,
  ADD_TIMER_KEY,
  REMOVE_TIMER_KEY,
  REMOVE_COMMAND_KEY,
  ADD_COMMAND_DESCRIPTION_KEY,
  ADD_COMMAND_DEFAULT_VALUE_KEY,
  REMOVE_DEFAULT_VALUE_KEY,
  ADD_LIST_KEY,
  REMOVE_LIST_KEY,
  ADD_LIST_ITEM_KEY,
  REMOVE_LIST_ITEM_KEY,
  UPDATE_LIST_ITEM_KEY,
  CLEAN_LIST_KEY,
  LIST_ON_KEY,
  LIST_OFF_KEY,
  ALLOW_MODS_ADMIN_COMMANDS_KEY,
];

export const BUILTIN_COMMANDS = [...USERS_ACTIONS_CONFIG, ...ADMIN_COMMANDS_CONFIG];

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



