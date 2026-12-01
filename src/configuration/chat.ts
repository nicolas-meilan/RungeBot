import { DEFAULT_VALORANT_TAG, DEFAULT_VALORANT_USERNAME } from '../services/valorant';

export const KEY_DELIMITER = '__';
export const STRING_PARAM = '__PARAM__';

export const COMMANDS_SEPARATOR = ' 💻 ';
export const AI_CONTEXT_LIMIT_MESSAGE = 'La consulta contiene más información de la que puedo procesar. Intentá hacer una consulta más simple o dividirla en varias partes.';
export const AI_CONTEXT_LIMIT_UNAVAILABLE_MESSAGE = 'No pude verificar cuánto contexto admite el modelo de IA. Intentá nuevamente más tarde o usá una consulta más simple.';
export const COMMANDS_RESPONSE_KEY = `${KEY_DELIMITER}COMMANDS${KEY_DELIMITER}`;
export const MOD_COMMANDS_RESPONSE_KEY = `${KEY_DELIMITER}MOD_COMMANDS${KEY_DELIMITER}`;
export const VIP_COMMANDS_RESPONSE_KEY = `${KEY_DELIMITER}VIP_COMMANDS${KEY_DELIMITER}`;

export const VALORANT_RANK_RESPONSE_KEY = `${KEY_DELIMITER}VALORANT_RANK${KEY_DELIMITER}`;
export const VALORANT_LAST_RANKED_RESPONSE_KEY = `${KEY_DELIMITER}VALORANT_LAST_RANKED${KEY_DELIMITER}`;
export const JOKES_KEY = `${KEY_DELIMITER}JOKES${KEY_DELIMITER}`;
export const PLAYERS_KEY = `${KEY_DELIMITER}PLAYERS${KEY_DELIMITER}`;

export const RESPONSES_KEYS = [
  VALORANT_RANK_RESPONSE_KEY,
  VALORANT_LAST_RANKED_RESPONSE_KEY,
  COMMANDS_RESPONSE_KEY,
  MOD_COMMANDS_RESPONSE_KEY,
  VIP_COMMANDS_RESPONSE_KEY,
  JOKES_KEY,
  PLAYERS_KEY,
];

export const COMMAND_DELIMITER = '/';

export const START_STREAM_KEY = '!online';
export const VIP_KEY = '!vip';
export const ADD_COMMAND_KEY = '!addcommand';
export const REMOVE_COMMAND_KEY = '!removecommand';
export const ADD_DEFAULT_VALUE_KEY = '!adddefaultvalue';
export const REMOVE_DEFAULT_VALUE_KEY = '!removedefaultvalue';
export const HELP_COMMAND = '!help';
export const COMMANDS_KEY = '!comandos';
export const MOD_COMMANDS_KEY = '!comandosmod';
export const VIP_COMMANDS_KEY = '!comandosvip';
export const JOKE_KEY = '!chiste';
export const JOKE_ALIAS_KEY = '!chistes';
export const PLAYERS_QUEUE_PRIORITY_BENEFITS = 'Suscriptores tienen __SUB__ minutos de prioridad y VIPs __VIP__ minutos';
export const VALORANT_RANK_KEY = '!rangovalorant';
export const VALORANT_RANK_ALIAS_KEY = '!rango';
export const VALORANT_ELO_KEY = '!elo';
export const VALORANT_RANK_ALIAS_2_KEY = '!valorantrango';
export const VALORANT_KEY = '!valorant';
export const VALORANT_ID_ALIAS_KEY = '!id';
export const LAST_RANKED_KEY = '!ultimarankedvalo';
export const LAST_RANKED_2_KEY = '!ultimaranked';
export const LAST_RANKED_ALIAS_KEY = '!ultimarankedvalorant';
export const LAST_GAME_KEY = '!ultimapartida';
export const FRIDGE_KEY = '!heladera';
export const AI_EXTERNAL_INFORMATION_ON_KEY = '!infoexternaon';
export const AI_EXTERNAL_INFORMATION_OFF_KEY = '!infoexternaoff';

export const BROADCASTER_MESSAGES_CONFIG = [
  START_STREAM_KEY,
  VIP_KEY,
  ADD_COMMAND_KEY,
  REMOVE_COMMAND_KEY,
  ADD_DEFAULT_VALUE_KEY,
  REMOVE_DEFAULT_VALUE_KEY,
  AI_EXTERNAL_INFORMATION_ON_KEY,
  AI_EXTERNAL_INFORMATION_OFF_KEY,
];

export const BOT_MESSAGES_CONFIG = [
  START_STREAM_KEY,
];

export const MOST_POPULAR_CLIP_KEY = '!topclip';
export const TTS_KEY = '!tts';
export const FULL_TTS_ON_KEY = '!iattson';
export const FULL_TTS_OFF_KEY = '!iattsoff';
export const TIMEOUT_KEY = '!timeout';
export const BAN_KEY = '!ban';
export const VALORANT_RANDOM_AGENT_KEY = '!agenterandom';
export const CREATE_CLIP_KEY = '!clip';
export const ADD_TO_PLAYERS_QUEUE_KEY = '!unirme';
export const ADD_TO_PLAYERS_QUEUE_KEY_ALIAS = '!unirse';
export const MOVE_PLAYER_FROM_QUEUE_KEY = '!mover';
export const DELETE_PLAYER_FROM_QUEUE_KEY = '!borrar';
export const ADD_MANUALLY_TO_PLAYERS_QUEUE_KEY = '!agregar';
export const LEAVE_PLAYERS_QUEUE_KEY = '!salir';
export const CLEAN_PLAYERS_QUEUE_KEY = '!limpiar';
export const PLAYERS_QUEUE_ON = '!listaon';
export const PLAYERS_QUEUE_OFF = '!listaoff';
export const PLAYERS_LIST_KEY = '!jugadores';
export const PLAYERS_LIST_ALIAS_KEY = '!lista';

export const LOTTERY_COMMAND = '!sorteo';
export const LOTTERY_STATUS_COMMAND = '!estoy';
export const LOTTERY_LIST_COMMAND = '!listasorteo';
export const LOTTERY_START_COMMAND = '!sortear';
export const LOTTERY_CLEAN_COMMAND = '!limpiarsorteo';
export const LOTTERY_REMOVE_COMMAND = '!borrardelsorteo';
export const LOTTERY_PAUSE_COMMAND = '!sorteooff';
export const LOTTERY_RESUME_COMMAND = '!sorteoon';

export const USERS_ACTIONS_CONFIG = [
  HELP_COMMAND,
  COMMANDS_KEY,
  MOD_COMMANDS_KEY,
  VIP_COMMANDS_KEY,
  PLAYERS_LIST_KEY,
  PLAYERS_LIST_ALIAS_KEY,
  JOKE_KEY,
  JOKE_ALIAS_KEY,
  CREATE_CLIP_KEY,
  ADD_TO_PLAYERS_QUEUE_KEY,
  ADD_TO_PLAYERS_QUEUE_KEY_ALIAS,
  LEAVE_PLAYERS_QUEUE_KEY,
  LOTTERY_COMMAND,
  LOTTERY_STATUS_COMMAND,
  LOTTERY_LIST_COMMAND,
  VALORANT_RANK_KEY,
  VALORANT_RANK_ALIAS_KEY,
  VALORANT_ELO_KEY,
  VALORANT_RANK_ALIAS_2_KEY,
  VALORANT_KEY,
  VALORANT_ID_ALIAS_KEY,
  LAST_RANKED_KEY,
  LAST_RANKED_ALIAS_KEY,
  LAST_GAME_KEY,
  LAST_RANKED_2_KEY,
];

export const VIP_ACTIONS_CONFIG = [
  TTS_KEY,
  VALORANT_RANDOM_AGENT_KEY,
  FRIDGE_KEY,
];

export const MODS_ACTIONS_CONFIG = [
  TIMEOUT_KEY,
  BAN_KEY,
  TTS_KEY,
  FULL_TTS_ON_KEY,
  FULL_TTS_OFF_KEY,
  MOST_POPULAR_CLIP_KEY,
  VALORANT_RANDOM_AGENT_KEY,
  MOVE_PLAYER_FROM_QUEUE_KEY,
  DELETE_PLAYER_FROM_QUEUE_KEY,
  ADD_MANUALLY_TO_PLAYERS_QUEUE_KEY,
  CLEAN_PLAYERS_QUEUE_KEY,
  PLAYERS_QUEUE_ON,
  PLAYERS_QUEUE_OFF,
  LOTTERY_START_COMMAND,
  LOTTERY_CLEAN_COMMAND,
  LOTTERY_REMOVE_COMMAND,
  LOTTERY_PAUSE_COMMAND,
  LOTTERY_RESUME_COMMAND,
];

export const GAME_SYMBOL = '🎮';

export const NEW_FOLLOWER_MESSAGE = `🎉 ¡Mil Gracias @${STRING_PARAM}1, por la buena onda y el follow! 🙌✨ ¡Bienvenido/a a la comunidad! 🎮🚀 ¡Se vienen cosas piolas!`;

export const NEW_SUB_MESSAGE = `🎉 ¡Mil gracias @${STRING_PARAM}1 por esa suscripción! 🙌✨ ¡Bienvenido/a a la banda de subs! 🎮🚀 ¡Ahora sos parte de la familia! 💜 ¡Alta facha!`;
export const NEW_GIFT_SUB_MESSAGE = `🎁 ¡@${STRING_PARAM}1 le regaló una sub a @${STRING_PARAM}2! 🙌✨ ¡Bienvenido/a a la banda de subs, @${STRING_PARAM}2! 🎮🚀 ¡Gracias por el aguante, @${STRING_PARAM}1! 💜 ¡Alta facha los dos!`;
export const NEW_COMMUNITY_GIFT_MESSAGE = `🎁 ¡@${STRING_PARAM}1 regaló ${STRING_PARAM}2 sub(s) a la comunidad! 🙌✨ ¡Un capo/capa total! 🎮🚀 ¡Gracias por el aguante y por sumar más gente a la banda de subs! 💜 ¡Alta facha!`;

export const BITS_MESSAGE = `🎉 ¡Mil Gracias @${STRING_PARAM}1 por tirar esos ${STRING_PARAM}2 bits! 💎✨ ¡Se re valora, amigo/a! 🔥`;

export const RAID_MESSAGE = `🚀 ¡Tremenda raid de @${STRING_PARAM}1! 🙌🔥 Bienvenidos a todos los ${STRING_PARAM}2 que vienen con la manada 🐺. Soy RungeKutta93, hacemos streams chill 😄 ¡También en TikTok! 👉 https://tiktok.com/@rungekutta93 | Kick 👉 https://kick.com/rungekutta93 | YouTube 👉 https://youtube.com/@rungekutta93 | Discord 👉 https://discord.gg/bHePmGSXVm 💜 Si tenés Prime, suscribite gratis y apoyá el canal. 🚀🔥`;
export const RAID_FOLLOW_MESSAGE = `🔥 ¡No olviden seguir a @${STRING_PARAM} en su canal! 👉 https://www.twitch.tv/${STRING_PARAM} 💜 ¡Gracias por la raid! 🙌`;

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
export const AI_EXTERNAL_INFO_LIMIT_MESSAGE = 'Che, me colgué buscando esa info externa. Probá preguntar de nuevo en un rato.';
export const AI_INVALID_RESPONSE_MESSAGE = 'No pude obtener una respuesta válida. Probá de nuevo, che.';

export const TTS_MOD_SENDER = 'Un moderador';
export const TTS_MESSAGE = `${STRING_PARAM}1 dijo: ${STRING_PARAM}2`;
export const FULL_TTS_ENABLED_MESSAGE = 'Modo TTS completo activo para la IA. Las respuestas de la IA saldrán por voz sin limitar caracteres.';
export const FULL_TTS_DISABLED_MESSAGE = 'Modo TTS completo desactivado para la IA. Volvió al TTS normal.';
export const AI_EXTERNAL_INFORMATION_ENABLED_MESSAGE = 'Información externa de la IA activada.';
export const AI_EXTERNAL_INFORMATION_DISABLED_MESSAGE = 'Información externa de la IA desactivada. La IA usará comandos y conversación breve.';
export const FRIDGE_JOKE_MESSAGE = `¿Cuál es la diferencia entre ${STRING_PARAM} y una heladera? Que la heladera no se queja cuando le sacás la carne.`;
export const FRIDGE_JOKE_ERROR_MESSAGE = 'Necesito un nombre o nick para el chiste. Ejemplo: !heladera @bazinga6701';
export const VALORANT_USER_NOT_FOUND_MESSAGE = `No encontré al usuario ${STRING_PARAM}. Revisá que exista y que el tag sea válido.`;
export const VALORANT_INVALID_TAG_MESSAGE = `Tag inválido. Usá solo el valor que va después del #, con hasta 5 caracteres alfanuméricos, por ejemplo: ${DEFAULT_VALORANT_USERNAME}#${DEFAULT_VALORANT_TAG}.`;
export const VALORANT_LOOKUP_ERROR_MESSAGE = `No pude consultar el valor de ${STRING_PARAM}. Probá con otro usuario o tag.`;

export const CLIP_ACTION_ERROR = 'Error con el clip';
export const PROCESSING_CLIP_ERROR = '⏳ Estamos procesando el clip, bancanos un toque...';
export const CLIP_ACTION_SUCCESS = `🎥 ¡Acá tenés el clip! 👉 ${STRING_PARAM}`;
export const CLIP_ACTION_SUCCESS_EDIT_AVAILABLE = `🎥 ¡Acá tenés el clip! 👉 ${STRING_PARAM}1 | 📝 Editá el clip acá: ${STRING_PARAM}2`;

export const START_ACTION_ERROR = `¡Eh, che! Ya estás online, no hace falta que lo digas de nuevo. 😎`;
export const START_ACTION_SUCCESS = `¡Faltan solo ${STRING_PARAM} minutos para arrancar! 🎮⏰ ¡Prepará el mate y ponete cómodo que se viene lo mejor! 🚀`;
export const STREAM_START_ALERT_LONG = `¡Falta poquito, ya estamos a full! 😎💥 ¡El stream está por arrancar, no te lo podés perder! 🔥`;
export const STREAM_START_ALERT_SHORT = '🚀 ¡Falta poquito! 🔥';

export const VIP_REQUEST_ACTION_SUCCESS = `🎉 ¡Felicitaciones @${STRING_PARAM}, ya sos VIP del canal! 🌟`;
export const VIP_REQUEST_ACTION_ERROR = `😔 @${STRING_PARAM}, hubo un problema al procesar tu solicitud de VIP. Por favor, solicitá el reembolso de tus RungeCoins. 💔`;

export const VALORANT_RANDOM_AGENT_ACTION = '🎰 ¡Girando, girando! 🔥 ¿Quién sale esta vez? 👀 ¡A meterle con todo! 💪🎮';

export const SACRIFICE_REASON = '🕯️🍀';
export const SACRIFICE_SUCCESS = `🕯️ @${STRING_PARAM}1 acaba de sacrificarse ${STRING_PARAM}2 por la victoria 🍀`;
export const SACRIFICE_ERROR = `⛔ No se pudo sacrificar a @${STRING_PARAM} ... es demasiado poderoso/a 🧙‍♂️`;

export const PLAYERS_QUEUE_SUCCESS_MESSAGE = `🔥 ¡La lista de cracks! 🔥: ${STRING_PARAM}`;
export const PLAYERS_QUEUE_CLEAN_SUCCESS_MESSAGE = '🎮 ¡La fila está vacía, todo en orden! 💥 Preparados para la próxima ronda. 🚀';
export const PLAYERS_QUEUE_NO_FOLLOWER = `🕹️ @${STRING_PARAM} Opa, primero tirate el follow así te sumás a la lista 😉. ¡Dale que es un clic nomás!`;
export const PLAYERS_QUEUE_ON_MESSAGE = '🟢 ¡La lista está abierta! Ya podés sumarte con !unirme. 🚀';
export const PLAYERS_QUEUE_OFF_MESSAGE = '🔴 La lista está cerrada por ahora. Solo se agregan jugadores manualmente. ⏸️';

export const LOTTERY_JOIN_SUCCESS = '🎉 @__PARAM__, ya estás participando del sorteo, mucha suerte!';
export const LOTTERY_ALREADY_JOINED = '👀 @__PARAM__, ya estabas anotado en el sorteo, tranqui que no te lo perdés.';
export const LOTTERY_STATUS_JOINED = '✅ @__PARAM__, estás inscripto en el sorteo, ¡que la suerte te acompañe!';
export const LOTTERY_STATUS_NOT_JOINED = '❌ @__PARAM__, no estás inscripto en el sorteo. Usá !sorteo para sumarte.';
export const LOTTERY_LIST = '🎲 Hay __PARAM__ personas participando del sorteo. ¡Mucha suerte a todos!';
export const LOTTERY_START_SUCCESS = '🎉 ¡El sorteo arrancó! En unos segundos te digo quién ganó...';
export const LOTTERY_START_WINNER = '🎉 El ganador es: @__PARAM__ ¡Felicitaciones!';
export const LOTTERY_CLEAN_SUCCESS = '🧹 El sorteo fue limpiado, todos pueden anotarse de nuevo.';
export const LOTTERY_REMOVE_SUCCESS = '🗑️ @__PARAM__ fue eliminado del sorteo.';
export const LOTTERY_REMOVE_FAIL = '❌ No se encontró a @__PARAM__ en el sorteo.';
export const LOTTERY_PAUSED = '🔴 El sorteo fue pausado, nadie puede anotarse por ahora. ⏸️';
export const LOTTERY_RESUMED = '🟢 El sorteo fue reanudado, ya pueden anotarse de nuevo. ▶️';
export const LOTTERY_NO_USERS = '⚠️ No hay usuarios anotados en el sorteo.';
export const LOTTERY_ONLY_SUBS = '⛔ Solo los suscriptores pueden participar en el sorteo. Si te copa, suscribite y probá suerte!';

export const REWARD_CLAIMED = `💰 ${STRING_PARAM}1 canjeó: ${STRING_PARAM}2`;
