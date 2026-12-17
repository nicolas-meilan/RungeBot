import type { DocsPageId, Localized, TemplateContext } from './model';

/*
 * What templates can use, by where they run: the documentation's tables and the "Variables and
 * functions" panel of the editors read it. tests/unit/docsReference.test.ts checks it against the
 * core, so a new variable, event, or built-in command fails until it is documented here.
 */

const COMMAND: TemplateContext[] = ['command', 'request', 'response', 'error'];
const EVERYWHERE: TemplateContext[] = [...COMMAND, 'event', 'timer', 'expiration'];

export interface ReferenceEntry {
  /** What is typed, without braces for variables: USER.username, if. */
  name: string;
  /** How it is written, ready to insert. */
  insert: string;
  contexts: TemplateContext[];
  description: Localized;
  /** Shown and inserted as written; one per language when it has text. */
  example?: string | Localized;
  /** Only in request headers (tokens and the channel's own variables). */
  secret?: boolean;
  /** Where the documentation explains it. */
  page: DocsPageId;
  anchor: string;
}

export const VARIABLES: ReferenceEntry[] = [
  {
    name: 'USER.username',
    insert: '{USER.username}',
    contexts: EVERYWHERE,
    description: {
      es: 'El usuario de Twitch de quien usó el comando, en minúsculas. En eventos, el nombre que manda Twitch; en timers y vencimientos, el broadcaster.',
      en: 'The Twitch login of whoever used the command, lowercase. In events, the name Twitch sends; in timers and expirations, the broadcaster.',
    },
    example: '@{USER.username}',
    page: 'variables',
    anchor: 'user',
  },
  {
    name: 'USER.displayName',
    insert: '{USER.displayName}',
    contexts: EVERYWHERE,
    description: {
      es: 'El nombre como se ve en el chat (con mayúsculas). En eventos, el nombre que manda Twitch; en timers y vencimientos, el broadcaster.',
      en: 'The name as the chat shows it (with capitals). In events, the name Twitch sends; in timers and expirations, the broadcaster.',
    },
    example: { es: '¡Hola, {USER.displayName}!', en: 'Hi, {USER.displayName}!' },
    page: 'variables',
    anchor: 'user',
  },
  {
    name: 'USER.id',
    insert: '{USER.id}',
    contexts: COMMAND,
    description: { es: 'El ID de Twitch de quien usó el comando.', en: 'The Twitch ID of whoever used the command.' },
    page: 'variables',
    anchor: 'user',
  },
  {
    name: 'USER.isMod',
    insert: '{USER.isMod}',
    contexts: COMMAND,
    description: { es: '`true` si es moderador, si no `false`.', en: '`true` for a moderator, otherwise `false`.' },
    example: { es: '{if=({USER.isMod} == true / Hola, mod / Hola)}', en: '{if=({USER.isMod} == true / Hi, mod / Hi)}' },
    page: 'variables',
    anchor: 'user',
  },
  {
    name: 'USER.isVip',
    insert: '{USER.isVip}',
    contexts: COMMAND,
    description: { es: '`true` si es VIP.', en: '`true` for a VIP.' },
    page: 'variables',
    anchor: 'user',
  },
  {
    name: 'USER.isSub',
    insert: '{USER.isSub}',
    contexts: COMMAND,
    description: { es: '`true` si está suscripto.', en: '`true` for a subscriber.' },
    example: { es: '{if=({USER.isSub} == true / ¡Gracias por el sub! / Suscríbete para apoyar el canal)}', en: '{if=({USER.isSub} == true / Thanks for subbing! / Subscribe to support the channel)}' },
    page: 'variables',
    anchor: 'user',
  },
  {
    name: 'USER.isBroadcaster',
    insert: '{USER.isBroadcaster}',
    contexts: COMMAND,
    description: { es: '`true` si es el dueño del canal.', en: '`true` for the channel owner.' },
    page: 'variables',
    anchor: 'user',
  },
  {
    name: 'VALUE',
    insert: '{VALUE}',
    contexts: [...COMMAND, 'event'],
    description: {
      es: 'Todo el texto que se escribió después del comando. En eventos, el mensaje del evento o, si no hay, el nombre de quien lo hizo.',
      en: 'All the text typed after the command. In events, the event message or, when there is none, the name of whoever did it.',
    },
    example: { es: '{USER.displayName} dice: {VALUE}', en: '{USER.displayName} says: {VALUE}' },
    page: 'variables',
    anchor: 'value',
  },
  {
    name: 'DATA',
    insert: '{DATA.}',
    contexts: [...COMMAND, 'event'],
    description: {
      es: 'Los datos del evento de Twitch (`{DATA.user_name}`, `{DATA.bits}`...), o el JSON que recibió el comando.',
      en: 'The data of the Twitch event (`{DATA.user_name}`, `{DATA.bits}`...), or the JSON the command received.',
    },
    example: '{DATA.user_name}',
    page: 'variables',
    anchor: 'data',
  },
  {
    name: 'BROADCASTER',
    insert: '{BROADCASTER}',
    contexts: EVERYWHERE,
    description: { es: 'El usuario de Twitch del canal.', en: 'The channel\'s Twitch login.' },
    example: 'twitch.tv/{BROADCASTER}',
    page: 'variables',
    anchor: 'channel',
  },
  {
    name: 'STREAM_IS_ONLINE',
    insert: '{STREAM_IS_ONLINE}',
    contexts: EVERYWHERE,
    description: { es: '`true` mientras el stream está en vivo.', en: '`true` while the stream is live.' },
    example: { es: '{if=({STREAM_IS_ONLINE} == true / ¡Estamos en vivo! / Ahora no hay stream)}', en: '{if=({STREAM_IS_ONLINE} == true / We are live! / No stream right now)}' },
    page: 'variables',
    anchor: 'channel',
  },
  {
    name: 'TIMESTAMP',
    insert: '{TIMESTAMP}',
    contexts: EVERYWHERE,
    description: { es: 'La hora actual, en milisegundos desde 1970.', en: 'The current time, in milliseconds since 1970.' },
    page: 'variables',
    anchor: 'channel',
  },
  {
    name: 'LIST',
    insert: '{LIST.}',
    contexts: EVERYWHERE,
    description: {
      es: 'Las listas del canal: `{LIST.nombre.value}` (todos los valores), `{LIST.nombre.find(clave).campo}` (un elemento), `{LIST.nombre.ison}` (si está abierta). En el editor de un canal aparecen también las listas que tiene, con sus campos.',
      en: 'The channel\'s lists: `{LIST.name.value}` (every value), `{LIST.name.find(key).field}` (one item), `{LIST.name.ison}` (whether it is open). In a channel\'s editor, its own lists show up too, with their fields.',
    },
    example: { es: '{separator=({LIST.cola.value}, ", ")}', en: '{separator=({LIST.queue.value}, ", ")}' },
    page: 'lists',
    anchor: 'read',
  },
  {
    name: 'MESSAGE',
    insert: '{MESSAGE}',
    contexts: ['event'],
    description: {
      es: 'El texto del evento: el mensaje de los bits o lo que escribió quien canjeó una recompensa.',
      en: 'The event\'s text: the message of the bits, or what the viewer typed when redeeming a reward.',
    },
    page: 'events',
    anchor: 'variables',
  },
  {
    name: 'EVENT_NAME',
    insert: '{EVENT_NAME}',
    contexts: ['event'],
    description: { es: 'La clave del evento que corrió: `onfollow`, o el título de la recompensa en minúsculas.', en: 'The key of the event that ran: `onfollow`, or the reward title in lowercase.' },
    page: 'events',
    anchor: 'variables',
  },
  {
    name: 'EVENT_TYPE',
    insert: '{EVENT_TYPE}',
    contexts: ['event'],
    description: { es: 'El tipo de Twitch del evento, como `channel.follow`.', en: 'The Twitch type of the event, such as `channel.follow`.' },
    page: 'events',
    anchor: 'variables',
  },
  {
    name: 'TIMER_NAME',
    insert: '{TIMER_NAME}',
    contexts: ['timer'],
    description: { es: 'El nombre del timer que corre.', en: 'The name of the running timer.' },
    page: 'timers',
    anchor: 'create',
  },
  {
    name: 'ITEM',
    insert: '{ITEM.}',
    contexts: ['expiration'],
    description: {
      es: 'El elemento que venció: `{ITEM.key}`, `{ITEM.value}`, `{ITEM.timestamp}` y sus otros campos.',
      en: 'The item that expired: `{ITEM.key}`, `{ITEM.value}`, `{ITEM.timestamp}`, and its other fields.',
    },
    example: '{ITEM.value}',
    page: 'lists',
    anchor: 'expiration',
  },
  {
    name: 'LIST_NAME',
    insert: '{LIST_NAME}',
    contexts: ['expiration'],
    description: { es: 'El nombre de la lista del elemento que venció.', en: 'The name of the list of the expired item.' },
    page: 'lists',
    anchor: 'expiration',
  },
  {
    name: 'ENDPOINT_RESPONSE',
    insert: '{ENDPOINT_RESPONSE.}',
    contexts: ['response'],
    description: {
      es: 'Lo que respondió la API. Se entra con puntos: `{ENDPOINT_RESPONSE.data.0.id}` es el `id` del primer elemento de `data`.',
      en: 'What the API answered. Go in with dots: `{ENDPOINT_RESPONSE.data.0.id}` is the `id` of the first item of `data`.',
    },
    example: '{ENDPOINT_RESPONSE.data.0.id}',
    page: 'requests',
    anchor: 'response',
  },
  {
    name: 'ENDPOINT_ERROR',
    insert: '{ENDPOINT_ERROR.status}',
    contexts: ['error'],
    description: {
      es: 'El error del request: `{ENDPOINT_ERROR.status}` (el código HTTP) y `{ENDPOINT_ERROR.data...}` (lo que respondió la API).',
      en: 'The request error: `{ENDPOINT_ERROR.status}` (the HTTP status) and `{ENDPOINT_ERROR.data...}` (what the API answered).',
    },
    page: 'requests',
    anchor: 'response',
  },
  {
    name: 'ENDPOINT_ARGUMENT',
    insert: '{ENDPOINT_ARGUMENT.}',
    contexts: COMMAND,
    description: {
      es: 'Los argumentos que recibió el comando, por nombre: `{ENDPOINT_ARGUMENT.usuario}` es lo mismo que `{usuario}`.',
      en: 'The arguments the command received, by name: `{ENDPOINT_ARGUMENT.user}` is the same as `{user}`.',
    },
    page: 'requests',
    anchor: 'response',
  },
];

/** The credentials and IDs the bot fills in requests (URL, headers, body). */
export const REQUEST_VARIABLES: ReferenceEntry[] = [
  {
    name: 'TWITCH_USER_ACCESS_TOKEN',
    insert: '{TWITCH_USER_ACCESS_TOKEN}',
    contexts: ['request'],
    secret: true,
    description: {
      es: 'El token de Twitch del broadcaster. En un header `Authorization` recibe solo el prefijo `Bearer`.',
      en: 'The broadcaster\'s Twitch token. In an `Authorization` header it gets the `Bearer` prefix by itself.',
    },
    page: 'requests',
    anchor: 'twitch',
  },
  {
    name: 'TWITCH_BOT_ACCESS_TOKEN',
    insert: '{TWITCH_BOT_ACCESS_TOKEN}',
    contexts: ['request'],
    secret: true,
    description: { es: 'El token de Twitch del bot.', en: 'The bot\'s Twitch token.' },
    page: 'requests',
    anchor: 'twitch',
  },
  {
    name: 'TWITCH_APP_CLIENT_ID',
    insert: '{TWITCH_APP_CLIENT_ID}',
    contexts: ['request'],
    description: { es: 'El Client ID de la aplicación de Twitch del bot (el header `Client-Id` de la API de Twitch).', en: 'The Client ID of the bot\'s Twitch application (the `Client-Id` header of the Twitch API).' },
    page: 'requests',
    anchor: 'twitch',
  },
  {
    name: 'TWITCH_BROADCASTER_ID',
    insert: '{TWITCH_BROADCASTER_ID}',
    contexts: ['request'],
    description: { es: 'El ID de Twitch del canal.', en: 'The channel\'s Twitch ID.' },
    page: 'requests',
    anchor: 'twitch',
  },
  {
    name: 'TWITCH_BROADCASTER_USERNAME',
    insert: '{TWITCH_BROADCASTER_USERNAME}',
    contexts: ['request'],
    description: { es: 'El usuario de Twitch del canal.', en: 'The channel\'s Twitch login.' },
    page: 'requests',
    anchor: 'twitch',
  },
  {
    name: 'TWITCH_BOT_USER_ID',
    insert: '{TWITCH_BOT_USER_ID}',
    contexts: ['request'],
    description: { es: 'El ID de Twitch del bot (para `moderator_id`, por ejemplo).', en: 'The bot\'s Twitch ID (for `moderator_id`, for example).' },
    page: 'requests',
    anchor: 'twitch',
  },
  {
    name: 'TWITCH_BOT_USERNAME',
    insert: '{TWITCH_BOT_USERNAME}',
    contexts: ['request'],
    description: { es: 'El usuario de Twitch del bot.', en: 'The bot\'s Twitch login.' },
    page: 'requests',
    anchor: 'twitch',
  },
  {
    name: 'API_KEY',
    insert: '{API_KEY}',
    contexts: ['request'],
    secret: true,
    description: {
      es: 'Cualquier otro nombre en mayúsculas es una variable del canal (sección Variables), como la clave de una API.',
      en: 'Any other uppercase name is a variable of the channel (Variables section), such as an API key.',
    },
    page: 'variables',
    anchor: 'own',
  },
];

export const FUNCTIONS: ReferenceEntry[] = [
  {
    name: 'if',
    insert: '{if=( == / / )}',
    contexts: EVERYWHERE,
    description: {
      es: 'Elige un texto según una comparación (`==`, `!=`, `>`, `<`, `>=`, `<=`). Los textos se comparan sin importar mayúsculas; los números, como números.',
      en: 'Picks a text by a comparison (`==`, `!=`, `>`, `<`, `>=`, `<=`). Texts compare ignoring letter case; numbers, as numbers.',
    },
    example: { es: '{if=({USER.isSub} == true / ¡Gracias por el sub! / Suscríbete 💜)}', en: '{if=({USER.isSub} == true / Thanks for subbing! / Subscribe 💜)}' },
    page: 'functions',
    anchor: 'if',
  },
  {
    name: 'math',
    insert: '{math=()}',
    contexts: EVERYWHERE,
    description: { es: 'Hace una cuenta: `+`, `-`, `*`, `/` y paréntesis. Los textos con números, como `{VALUE}`, cuentan como números.', en: 'Does arithmetic: `+`, `-`, `*`, `/`, and parentheses. Texts holding numbers, such as `{VALUE}`, count as numbers.' },
    example: '{math=(({DATA.viewers} * 2) + 1)}',
    page: 'functions',
    anchor: 'math',
  },
  {
    name: 'random',
    insert: '{random=(1,6)}',
    contexts: EVERYWHERE,
    description: {
      es: 'Un número entero al azar entre dos números, un texto al azar (`{random=(Sí,No)}`, todos con la misma probabilidad, o con `texto:porcentaje`, donde el último se lleva el resto), o un elemento al azar de una lista del canal: `{random=({LIST.sorteo.value})}`.',
      en: 'A random whole number between two numbers, a random text (`{random=(Yes,No)}`, all with the same chance, or with `text:percent`, where the last one takes the rest), or a random item of a channel list: `{random=({LIST.raffle.value})}`.',
    },
    example: { es: '{random=(¡Crítico!:10,Normal)}', en: '{random=(Critical hit!:10,Normal hit)}' },
    page: 'functions',
    anchor: 'random',
  },
  {
    name: 'username',
    insert: '{username=()}',
    contexts: EVERYWHERE,
    description: { es: 'Limpia un nombre de usuario: saca la `@` y lo pasa a minúsculas.', en: 'Cleans a username: removes the `@` and lowercases it.' },
    example: { es: '{username=({usuario})}', en: '{username=({user})}' },
    page: 'functions',
    anchor: 'username',
  },
  {
    name: 'compareDate',
    insert: '{compareDate=(date1, date2, en)}',
    contexts: EVERYWHERE,
    description: {
      es: 'Calcula la diferencia entre dos fechas. Acepta fechas ISO 8601 o timestamps Unix en segundos o milisegundos. El tercer argumento `en` cambia las unidades al inglés; si se omite, usa español.',
      en: 'Calculates the difference between two dates. Accepts ISO 8601 dates or Unix timestamps in seconds or milliseconds. Add `en` as a third argument for English units; it defaults to Spanish.',
    },
    example: '{compareDate=({DATA.start_date}, {DATA.end_date})}',
    page: 'functions',
    anchor: 'compareDate',
  },
  {
    name: 'separator',
    insert: '{separator=(, ", ")}',
    contexts: EVERYWHERE,
    description: { es: 'Une una lista de valores con un separador (también se escribe `join`).', en: 'Joins a list of values with a separator (also written `join`).' },
    example: { es: '{separator=({LIST.cola.value}, ", ")}', en: '{separator=({LIST.queue.value}, ", ")}' },
    page: 'functions',
    anchor: 'separator',
  },
  {
    name: 'split',
    insert: '{split=(, ",")}',
    contexts: EVERYWHERE,
    description: { es: 'Corta un texto en una lista de valores, sin espacios de más ni valores vacíos.', en: 'Splits a text into a list of values, without extra spaces or empty values.' },
    example: '{split=({tags}, ",")}',
    page: 'functions',
    anchor: 'split',
  },
  {
    name: 'truncate',
    insert: '{truncate=( / 50)}',
    contexts: EVERYWHERE,
    description: { es: 'Corta un texto a una cantidad de caracteres.', en: 'Cuts a text to a number of characters.' },
    example: '{truncate=({VALUE} / 50)}',
    page: 'functions',
    anchor: 'truncate',
  },
  {
    name: 'sortlist',
    insert: '{sortlist=(, , " | ", desc, number, numbered)}',
    contexts: EVERYWHERE,
    description: {
      es: 'Ordena unos valores según otros (por ejemplo nombres por puntos) y los une: valores, orden, separador, `asc`/`desc`, y opcionalmente `text`/`number` y `numbered`.',
      en: 'Sorts some values by others (names by points, for example) and joins them: values, order, separator, `asc`/`desc`, and optionally `text`/`number` and `numbered`.',
    },
    example: { es: '{sortlist=({LIST.torneo.value}, {LIST.torneo.puntos}, " | ", desc, number, numbered)}', en: '{sortlist=({LIST.tournament.value}, {LIST.tournament.points}, " | ", desc, number, numbered)}' },
    page: 'functions',
    anchor: 'sortlist',
  },
  {
    name: 'command',
    insert: '{command=(!)}',
    contexts: EVERYWHERE,
    description: {
      es: 'Corre otro comando (guardado o integrado) y pone su respuesta en ese lugar. Sus argumentos van después del alias.',
      en: 'Runs another command (stored or built-in) and puts its answer in that place. Its arguments go after the alias.',
    },
    example: '{command=(!tip)}',
    page: 'subcommands',
    anchor: 'calling',
  },
  {
    name: 'withevent',
    insert: '{withevent=(!)}',
    contexts: EVERYWHERE,
    description: {
      es: 'Como `command`, pero además avisa al overlay que ese comando corrió, como si lo hubieran escrito en el chat.',
      en: 'Like `command`, but it also tells the overlay that the command ran, as if it had been typed in the chat.',
    },
    example: { es: '{withevent=(!alerta {DATA.user_name})}', en: '{withevent=(!alert {DATA.user_name})}' },
    page: 'subcommands',
    anchor: 'calling',
  },
  {
    name: 'silent',
    insert: '{silent=()}',
    contexts: EVERYWHERE,
    description: {
      es: 'Corre lo de adentro sin mostrar nada en el chat. Sirve para esconder el `true`/`false` de las funciones de listas.',
      en: 'Runs what is inside without showing anything in the chat. Useful to hide the `true`/`false` of the list functions.',
    },
    example: { es: '{silent=({addlistitem=(cola, {USER.username})})}', en: '{silent=({addlistitem=(queue, {USER.username})})}' },
    page: 'functions',
    anchor: 'silent',
  },
  {
    name: 'delay',
    insert: '{delay=(10 / )}',
    contexts: ['command', 'response', 'error', 'event', 'timer'],
    description: {
      es: 'Manda un texto como mensaje aparte, de 1 a 300 segundos después (hasta 3 por comando). No va en URLs, headers ni bodies.',
      en: 'Sends a text as a separate message, 1 to 300 seconds later (up to 3 per command). Not in URLs, headers, or bodies.',
    },
    example: { es: '{delay=(30 / ¡Se termina el tiempo!)}', en: '{delay=(30 / Time is up!)}' },
    page: 'functions',
    anchor: 'delay',
  },
  {
    name: 'addlistitem',
    insert: '{addlistitem=(,)}',
    contexts: EVERYWHERE,
    description: {
      es: 'Agrega un elemento a una lista: un texto (que es la clave y el valor) o un JSON `{"key":"...","value":"..."}`. Responde `true`, o `false` si la clave ya está o la lista está cerrada.',
      en: 'Adds an item to a list: a text (both its key and its value) or a JSON `{"key":"...","value":"..."}`. Answers `true`, or `false` when the key is taken or the list is closed.',
    },
    example: { es: '{addlistitem=(cola, {"key":"{USER.username}","value":"{USER.displayName}"})}', en: '{addlistitem=(queue, {"key":"{USER.username}","value":"{USER.displayName}"})}' },
    page: 'lists',
    anchor: 'change',
  },
  {
    name: 'updatelistitem',
    insert: '{updatelistitem=(, , )}',
    contexts: EVERYWHERE,
    description: {
      es: 'Cambia el elemento con esa clave: un texto pasa a ser su valor, un JSON cambia esos campos. Funciona con la lista cerrada. Responde `true` o `false`.',
      en: 'Changes the item with that key: a text becomes its value, a JSON changes those fields. Works on closed lists. Answers `true` or `false`.',
    },
    example: { es: '{updatelistitem=(torneo, {USER.username}, {"puntos":4})}', en: '{updatelistitem=(tournament, {USER.username}, {"points":4})}' },
    page: 'lists',
    anchor: 'change',
  },
  {
    name: 'removelistitem',
    insert: '{removelistitem=(,)}',
    contexts: EVERYWHERE,
    description: {
      es: 'Borra el elemento con esa clave. Responde `true`, o `false` si no estaba.',
      en: 'Removes the item with that key. Answers `true`, or `false` when it was not there.',
    },
    example: { es: '{removelistitem=(cola, {LIST.cola.key.0})}', en: '{removelistitem=(queue, {LIST.queue.key.0})}' },
    page: 'lists',
    anchor: 'change',
  },
  {
    name: 'cleanlist',
    insert: '{cleanlist=()}',
    contexts: EVERYWHERE,
    description: {
      es: 'Borra todos los elementos de una lista sin borrar la lista.',
      en: 'Removes every item of a list without removing the list.',
    },
    example: { es: '{cleanlist=(cola)}', en: '{cleanlist=(queue)}' },
    page: 'lists',
    anchor: 'change',
  },
  {
    name: 'liston',
    insert: '{liston=()}',
    contexts: EVERYWHERE,
    description: {
      es: 'Abre una lista para que acepte elementos nuevos.',
      en: 'Opens a list so it takes new items.',
    },
    example: { es: '{silent=({liston=(cola)})}🔓 Cola abierta', en: '{silent=({liston=(queue)})}🔓 Queue open' },
    page: 'lists',
    anchor: 'change',
  },
  {
    name: 'listoff',
    insert: '{listoff=()}',
    contexts: EVERYWHERE,
    description: {
      es: 'Cierra una lista: no acepta elementos nuevos, pero se pueden cambiar y borrar los que tiene.',
      en: 'Closes a list: it takes no new items, but the ones it has can still change or go.',
    },
    example: { es: '{silent=({listoff=(cola)})}🔒 Cola cerrada', en: '{silent=({listoff=(queue)})}🔒 Queue closed' },
    page: 'lists',
    anchor: 'change',
  },
  {
    name: 'addlist',
    insert: '{addlist=()}',
    contexts: EVERYWHERE,
    description: {
      es: 'Crea una lista, o cambia su vencimiento: nombre, y opcionales un elemento JSON, la duración (`30m`, `12h`, `14d`, `off`) y la acción por cada elemento vencido, que se guarda tal cual.',
      en: 'Creates a list, or changes its expiration: name, and optionally a JSON item, the duration (`30m`, `12h`, `14d`, `off`), and the action for each expired item, stored as written.',
    },
    example: { es: '{addlist=(sorteo, 12h, {ITEM.value} salió del sorteo)}', en: '{addlist=(giveaway, 12h, {ITEM.value} left the giveaway)}' },
    page: 'lists',
    anchor: 'change',
  },
  {
    name: 'removelist',
    insert: '{removelist=()}',
    contexts: EVERYWHERE,
    description: {
      es: 'Borra una lista y todos sus elementos.',
      en: 'Removes a list and all of its items.',
    },
    example: { es: '{removelist=(sorteo)}', en: '{removelist=(giveaway)}' },
    page: 'lists',
    anchor: 'change',
  },
];

/** A field of {DATA...}. */
export interface EventField {
  /** With dots: reward.title. */
  path: string;
  description: Localized;
}

export interface EventReference {
  key: string;
  /** The EventSub subscription type. */
  twitchType: string;
  description: Localized;
  /** Every field of {DATA...}: what Twitch documents for the subscription version the bot uses, the most used first. */
  fields: EventField[];
}

/** The channel the event happened in, which Twitch sends with almost every event. */
const CHANNEL_FIELDS: EventField[] = [
  { path: 'broadcaster_user_name', description: { es: 'El nombre de tu canal, como se ve en el chat.', en: 'The name of your channel, as the chat shows it.' } },
  { path: 'broadcaster_user_login', description: { es: 'El usuario de Twitch de tu canal, en minúsculas.', en: 'The Twitch login of your channel, lowercase.' } },
  { path: 'broadcaster_user_id', description: { es: 'El ID de Twitch de tu canal.', en: 'The Twitch ID of your channel.' } },
];

const REDEMPTION_FIELDS: EventField[] = [
  { path: 'user_name', description: { es: 'El nombre de quien canjeó, como se ve en el chat.', en: 'The name of whoever redeemed it, as the chat shows it.' } },
  { path: 'user_login', description: { es: 'El usuario de Twitch de quien canjeó, en minúsculas.', en: 'The Twitch login of whoever redeemed it, lowercase.' } },
  { path: 'user_id', description: { es: 'El ID de Twitch de quien canjeó.', en: 'The Twitch ID of whoever redeemed it.' } },
  { path: 'user_input', description: { es: 'Lo que escribió, si la recompensa pide texto.', en: 'What they typed, when the reward asks for text.' } },
  { path: 'reward.title', description: { es: 'El título de la recompensa.', en: 'The title of the reward.' } },
  { path: 'reward.cost', description: { es: 'Cuántos puntos cuesta.', en: 'How many points it costs.' } },
  { path: 'reward.prompt', description: { es: 'La descripción de la recompensa.', en: 'The description of the reward.' } },
  { path: 'reward.id', description: { es: 'El ID de la recompensa.', en: 'The ID of the reward.' } },
  { path: 'id', description: { es: 'El ID del canje.', en: 'The ID of the redemption.' } },
  { path: 'status', description: { es: 'El estado del canje: `unfulfilled` (pendiente), `fulfilled` (completado), `canceled` o `unknown`.', en: 'The state of the redemption: `unfulfilled`, `fulfilled`, `canceled`, or `unknown`.' } },
  { path: 'redeemed_at', description: { es: 'Cuándo se canjeó (fecha ISO).', en: 'When it was redeemed (ISO date).' } },
  ...CHANNEL_FIELDS,
];

export const EVENTS: EventReference[] = [
  {
    key: 'onfollow',
    twitchType: 'channel.follow',
    description: { es: 'Alguien empezó a seguir el canal.', en: 'Someone followed the channel.' },
    fields: [
      { path: 'user_name', description: { es: 'El nombre de quien empezó a seguirte, como se ve en el chat.', en: 'The name of the new follower, as the chat shows it.' } },
      { path: 'user_login', description: { es: 'El usuario de Twitch de quien empezó a seguirte, en minúsculas.', en: 'The Twitch login of the new follower, lowercase.' } },
      { path: 'user_id', description: { es: 'El ID de Twitch de quien empezó a seguirte.', en: 'The Twitch ID of the new follower.' } },
      { path: 'followed_at', description: { es: 'Cuándo empezó a seguirte (fecha ISO).', en: 'When they followed (ISO date).' } },
      ...CHANNEL_FIELDS,
    ],
  },
  {
    key: 'onsub',
    twitchType: 'channel.subscribe',
    description: { es: 'Una suscripción nueva (también las regaladas, con `is_gift`).', en: 'A new subscription (gifted ones too, with `is_gift`).' },
    fields: [
      { path: 'user_name', description: { es: 'El nombre de quien se suscribió, como se ve en el chat.', en: 'The name of the subscriber, as the chat shows it.' } },
      { path: 'user_login', description: { es: 'El usuario de Twitch de quien se suscribió, en minúsculas.', en: 'The Twitch login of the subscriber, lowercase.' } },
      { path: 'user_id', description: { es: 'El ID de Twitch de quien se suscribió.', en: 'The Twitch ID of the subscriber.' } },
      { path: 'tier', description: { es: 'El nivel: `1000`, `2000` o `3000` (1, 2 o 3).', en: 'The tier: `1000`, `2000`, or `3000` (1, 2, or 3).' } },
      { path: 'is_gift', description: { es: '`true` si se la regalaron.', en: '`true` when it was a gift.' } },
      { path: 'is_free_trial', description: { es: '`true` si empieza como prueba gratis.', en: '`true` when it starts as a free trial.' } },
      ...CHANNEL_FIELDS,
    ],
  },
  {
    key: 'ongift',
    twitchType: 'channel.subscription.gift',
    description: { es: 'Alguien regaló suscripciones.', en: 'Someone gifted subscriptions.' },
    fields: [
      { path: 'user_name', description: { es: 'El nombre de quien regaló (vacío si es anónimo), como se ve en el chat.', en: 'The name of the gifter (empty when anonymous), as the chat shows it.' } },
      { path: 'user_login', description: { es: 'El usuario de Twitch de quien regaló (vacío si es anónimo), en minúsculas.', en: 'The Twitch login of the gifter (empty when anonymous), lowercase.' } },
      { path: 'user_id', description: { es: 'El ID de Twitch de quien regaló (vacío si es anónimo).', en: 'The Twitch ID of the gifter (empty when anonymous).' } },
      { path: 'total', description: { es: 'Cuántas suscripciones regaló.', en: 'How many subscriptions they gifted.' } },
      { path: 'tier', description: { es: 'El nivel: `1000`, `2000` o `3000` (1, 2 o 3).', en: 'The tier: `1000`, `2000`, or `3000` (1, 2, or 3).' } },
      { path: 'cumulative_total', description: { es: 'Cuántas regaló en total en el canal (vacío si es anónimo o no lo comparte).', en: 'How many they have gifted in the channel (empty when anonymous or not shared).' } },
      { path: 'is_anonymous', description: { es: '`true` si el regalo es anónimo.', en: '`true` for an anonymous gift.' } },
      ...CHANNEL_FIELDS,
    ],
  },
  {
    key: 'onbits',
    twitchType: 'channel.cheer',
    description: { es: 'Alguien tiró bits.', en: 'Someone cheered bits.' },
    fields: [
      { path: 'user_name', description: { es: 'El nombre de quien tiró los bits (vacío si es anónimo), como se ve en el chat.', en: 'The name of whoever cheered (empty when anonymous), as the chat shows it.' } },
      { path: 'user_login', description: { es: 'El usuario de Twitch de quien tiró los bits (vacío si es anónimo), en minúsculas.', en: 'The Twitch login of whoever cheered (empty when anonymous), lowercase.' } },
      { path: 'user_id', description: { es: 'El ID de Twitch de quien tiró los bits (vacío si es anónimo).', en: 'The Twitch ID of whoever cheered (empty when anonymous).' } },
      { path: 'bits', description: { es: 'Cuántos bits.', en: 'How many bits.' } },
      { path: 'message', description: { es: 'El mensaje, con los emotes de bits (`Cheer100`).', en: 'The message, with its cheermotes (`Cheer100`).' } },
      { path: 'is_anonymous', description: { es: '`true` si son anónimos.', en: '`true` for an anonymous cheer.' } },
      ...CHANNEL_FIELDS,
    ],
  },
  {
    key: 'onraid',
    twitchType: 'channel.raid',
    description: { es: 'Entró un raid.', en: 'An incoming raid.' },
    fields: [
      { path: 'from_broadcaster_user_name', description: { es: 'El nombre del canal que te raidea, como se ve en el chat.', en: 'The name of the raiding channel, as the chat shows it.' } },
      { path: 'from_broadcaster_user_login', description: { es: 'El usuario de Twitch del canal que te raidea, en minúsculas.', en: 'The Twitch login of the raiding channel, lowercase.' } },
      { path: 'from_broadcaster_user_id', description: { es: 'El ID de Twitch del canal que te raidea.', en: 'The Twitch ID of the raiding channel.' } },
      { path: 'viewers', description: { es: 'Cuánta gente trae el raid.', en: 'How many viewers the raid brings.' } },
      { path: 'to_broadcaster_user_name', description: { es: 'El nombre de tu canal, que recibe el raid, como se ve en el chat.', en: 'The name of your channel, which gets the raid, as the chat shows it.' } },
      { path: 'to_broadcaster_user_login', description: { es: 'El usuario de Twitch de tu canal, que recibe el raid, en minúsculas.', en: 'The Twitch login of your channel, which gets the raid, lowercase.' } },
      { path: 'to_broadcaster_user_id', description: { es: 'El ID de Twitch de tu canal, que recibe el raid.', en: 'The Twitch ID of your channel, which gets the raid.' } },
    ],
  },
  {
    key: 'onpowerup',
    twitchType: 'channel.channel_points_custom_reward_redemption.add',
    description: { es: 'Un canje de puntos de canal de una recompensa sin acción propia.', en: 'A channel point redemption of a reward without an action of its own.' },
    fields: REDEMPTION_FIELDS,
  },
  {
    key: 'onpowerupclaim',
    twitchType: 'channel.channel_points_custom_reward_redemption.add',
    description: { es: 'Cada canje de puntos de canal, antes de la acción de su recompensa.', en: 'Every channel point redemption, before its reward\'s action.' },
    fields: REDEMPTION_FIELDS,
  },
  {
    key: 'onchannelupdate',
    twitchType: 'channel.update',
    description: { es: 'Cambió el título o la categoría.', en: 'The title or the category changed.' },
    fields: [
      { path: 'title', description: { es: 'El título del stream.', en: 'The title of the stream.' } },
      { path: 'category_name', description: { es: 'El nombre de la categoría.', en: 'The name of the category.' } },
      { path: 'category_id', description: { es: 'El ID de la categoría.', en: 'The ID of the category.' } },
      { path: 'language', description: { es: 'El código del idioma del stream, como `es`.', en: 'The language code of the stream, such as `en`.' } },
      { path: 'content_classification_labels', description: { es: 'Las etiquetas de clasificación de contenido, separadas por comas.', en: 'The content classification labels, separated by commas.' } },
      ...CHANNEL_FIELDS,
    ],
  },
  {
    key: 'onstreamonline',
    twitchType: 'stream.online',
    description: { es: 'Empezó el stream.', en: 'The stream started.' },
    fields: [
      { path: 'started_at', description: { es: 'Cuándo empezó (fecha ISO).', en: 'When it started (ISO date).' } },
      { path: 'type', description: { es: 'El tipo de stream: casi siempre `live`.', en: 'The type of stream: almost always `live`.' } },
      { path: 'id', description: { es: 'El ID del stream.', en: 'The ID of the stream.' } },
      ...CHANNEL_FIELDS,
    ],
  },
  {
    key: 'onstreamoffline',
    twitchType: 'stream.offline',
    description: { es: 'Terminó el stream.', en: 'The stream ended.' },
    fields: [
      { path: 'id', description: { es: 'El ID del stream.', en: 'The ID of the stream.' } },
      ...CHANNEL_FIELDS,
    ],
  },
];

/** The fields of an event's {DATA...}; a channel point reward (its key is its title) has those of a redemption. */
const fieldsOf = (sourceType: 'eventsub' | 'powerup', eventKey: string): EventField[] => (
  sourceType === 'powerup' ? REDEMPTION_FIELDS : EVENTS.find(({ key }) => key === eventKey)?.fields ?? []
);

/** Everything one event brings in {DATA...}, written out and ready to insert. */
export const eventVariablesFor = (sourceType: 'eventsub' | 'powerup', eventKey: string): ReferenceEntry[] => (
  fieldsOf(sourceType, eventKey).map(({ path, description }) => ({
    name: `DATA.${path}`, insert: `{DATA.${path}}`, contexts: ['event'], description, page: 'events', anchor: 'list',
  }))
);

export interface BuiltinReference {
  command: string;
  usage: string;
  description: Localized;
}

export const INFO_BUILTINS: BuiltinReference[] = [
  { command: '!help', usage: '!help !comando', description: { es: 'Muestra la descripción, el uso y el permiso de un comando.', en: 'Shows a command\'s description, usage, and permission.' } },
  { command: '!commands', usage: '', description: { es: 'Los comandos que puede usar cualquiera.', en: 'The commands anyone can use.' } },
  { command: '!vipcommands', usage: '', description: { es: 'Los comandos para VIPs.', en: 'The commands for VIPs.' } },
  { command: '!modcommands', usage: '', description: { es: 'Los comandos para moderadores.', en: 'The commands for moderators.' } },
  { command: '!hiddencommands', usage: '', description: { es: 'Los comandos ocultos que solo llaman otros comandos, eventos y timers.', en: 'The hidden commands that only other commands, events, and timers call.' } },
  { command: '!admincommands', usage: '', description: { es: 'Los comandos integrados que manejan el bot.', en: 'The built-in commands that manage the bot.' } },
];

export const ADMIN_BUILTINS: BuiltinReference[] = [
  { command: '!allowmodsadmincommands', usage: '[on|off]', description: { es: 'Deja (o no) que los moderadores usen estos comandos. Solo el broadcaster, y solo desde el chat.', en: 'Lets (or not) moderators use these commands. Only the broadcaster, and only from the chat.' } },
  { command: '!addcommand', usage: '!nombre[,!alias] / respuesta [/ opciones] [/ descripción]', description: { es: 'Crea un comando.', en: 'Creates a command.' } },
  { command: '!addcommanddescription', usage: '!nombre / descripción', description: { es: 'Cambia la descripción de un comando.', en: 'Changes a command\'s description.' } },
  { command: '!removecommand', usage: '!alias', description: { es: 'Borra un alias; con el último, el comando.', en: 'Removes an alias; with the last one, the command.' } },
  { command: '!addcommanddefaultvalue', usage: '!nombre[.campo] / clave / valor [/ valor ...]', description: { es: 'Guarda valores por defecto.', en: 'Stores default values.' } },
  { command: '!removedefaultvalue', usage: '!nombre[.campo] [/ clave]', description: { es: 'Borra valores por defecto.', en: 'Removes default values.' } },
  { command: '!addevent', usage: 'evento / acción [/ descripción]', description: { es: 'Pone la acción de un evento o recompensa.', en: 'Sets the action of an event or reward.' } },
  { command: '!removeevent', usage: 'evento', description: { es: 'Borra la acción de un evento.', en: 'Removes an event\'s action.' } },
  { command: '!addtimer', usage: 'nombre / minutos / acción [/ descripción]', description: { es: 'Crea o reemplaza un timer.', en: 'Creates or replaces a timer.' } },
  { command: '!removetimer', usage: 'nombre', description: { es: 'Borra un timer.', en: 'Removes a timer.' } },
  { command: '!addlist', usage: 'nombre [/ {elemento}] [/ duración [/ acción]]', description: { es: 'Crea una lista o cambia su vencimiento.', en: 'Creates a list or changes its expiration.' } },
  { command: '!removelist', usage: 'nombre', description: { es: 'Borra una lista y sus elementos.', en: 'Removes a list and its items.' } },
  { command: '!addlistitem', usage: 'lista / texto | lista / {"key":"...","value":"..."}', description: { es: 'Agrega un elemento: un texto es su clave y su valor. Responde `true` o `false`.', en: 'Adds an item: a text is both its key and its value. Answers `true` or `false`.' } },
  { command: '!updatelistitem', usage: 'lista / clave / texto | lista / clave / {"campo":"valor"}', description: { es: 'Cambia un elemento: un texto pasa a ser su valor. Responde `true` o `false`.', en: 'Changes an item: a text becomes its value. Answers `true` or `false`.' } },
  { command: '!removelistitem', usage: 'lista / clave', description: { es: 'Borra un elemento. Responde `true` o `false`.', en: 'Removes an item. Answers `true` or `false`.' } },
  { command: '!cleanlist', usage: 'lista', description: { es: 'Borra todos los elementos de una lista.', en: 'Removes every item of a list.' } },
  { command: '!liston', usage: 'lista', description: { es: 'Abre una lista para elementos nuevos.', en: 'Opens a list for new items.' } },
  { command: '!listoff', usage: 'lista', description: { es: 'Cierra una lista: no acepta elementos nuevos.', en: 'Closes a list: it takes no new items.' } },
];

/** Every entry a template in these contexts can use. */
export const entriesFor = (entries: ReferenceEntry[], contexts: TemplateContext[]): ReferenceEntry[] => (
  entries.filter((entry) => entry.contexts.some((context) => contexts.includes(context)))
);

/** What fired an overlay element: a command (stored or built-in), or a Twitch event or reward. */
export type OverlaySource = 'command' | 'event';

export interface OverlayVariable extends ReferenceEntry {
  sources: OverlaySource[];
}

const overlayVariable = (name: string, sources: OverlaySource[], description: Localized, extra: Partial<OverlayVariable> = {}): OverlayVariable => ({
  name, insert: `{${name}}`, contexts: [], sources, description, page: 'overlay', anchor: 'variables', ...extra,
});

const BOTH: OverlaySource[] = ['command', 'event'];

/*
 * What the overlay fills in its elements (apps/overlay/src/template.ts). The {DATA...} fields depend
 * on the trigger: overlayVariablesFor adds them. tests/unit/docsReference.test.ts checks this list
 * against the overlay runtime.
 */
export const OVERLAY_VARIABLES: OverlayVariable[] = [
  overlayVariable('USER.username', BOTH, { es: 'El usuario de Twitch de quien usó el comando o generó el evento, en minúsculas.', en: 'The Twitch login of whoever used the command or caused the event, lowercase.' }),
  overlayVariable('USER.displayName', BOTH, { es: 'Su nombre como se ve en el chat. En un raid, el canal que raideó.', en: 'Their name as the chat shows it. In a raid, the raiding channel.' }),
  overlayVariable('USER.id', ['command'], { es: 'El ID de Twitch de quien usó el comando.', en: 'The Twitch ID of whoever used the command.' }),
  overlayVariable('USER.isMod', ['command'], { es: '`true` si es moderador.', en: '`true` if they are a moderator.' }),
  overlayVariable('USER.isVip', ['command'], { es: '`true` si es VIP.', en: '`true` if they are a VIP.' }),
  overlayVariable('USER.isSub', ['command'], { es: '`true` si está suscripto.', en: '`true` if they are subscribed.' }),
  overlayVariable('USER.isBroadcaster', ['command'], { es: '`true` si es el dueño del canal.', en: '`true` if they own the channel.' }),
  overlayVariable('VALUE', BOTH, { es: 'Todo lo que se escribió después del comando. En eventos, el mensaje o, si no hay, el usuario.', en: 'Everything typed after the command. In events, the message or, without one, the user.' }),
  overlayVariable('MESSAGE', BOTH, { es: 'El mensaje del evento: el texto de un canje, de los bits o de la suscripción.', en: 'The event\'s message: the text of a redemption, the bits, or the subscription.' }),
  overlayVariable('RESPONSE', BOTH, { es: 'Lo que el bot respondió en el chat.', en: 'What the bot answered in the chat.' }),
  overlayVariable('SILENT_RESPONSE', BOTH, { es: 'El texto de `{silent=(...)}`: lo que la respuesta calculó sin mandarlo al chat. Ideal para texto a voz.', en: 'The text of `{silent=(...)}`: what the response worked out without sending it to the chat. Handy for text-to-speech.' }, { example: { es: '{silent=({USER.displayName} dijo: {VALUE})}', en: '{silent=({USER.displayName} said: {VALUE})}' } }),
  overlayVariable('ENDPOINT_RESPONSE.<field>', ['command'], {
    es: 'La respuesta de la request del comando (o de un comando que llamó). Los campos dependen de la API; se escriben con puntos, y los índices de listas con números.',
    en: 'The answer of the command\'s request (or of a command it called). The fields depend on the API; write them with dots, and list indexes as numbers.',
  }, { insert: '{ENDPOINT_RESPONSE.}', example: '{ENDPOINT_RESPONSE.data.0.id}' }),
  overlayVariable('EVENT_NAME', BOTH, { es: 'El comando o el evento que corrió: `!clip`, `onfollow`, o el título de la recompensa.', en: 'The command or event that ran: `!clip`, `onfollow`, or the reward title.' }),
  overlayVariable('EVENT_TYPE', BOTH, { es: '`eventsub` o `powerup` en eventos; `chat` o `command` en comandos.', en: '`eventsub` or `powerup` for events; `chat` or `command` for commands.' }),
  overlayVariable('EVENT.key', ['event'], { es: 'La clave del evento: `onfollow`, o el título de la recompensa en minúsculas.', en: 'The event key: `onfollow`, or the reward title in lowercase.' }),
  overlayVariable('EVENT.sourceType', ['event'], { es: '`eventsub` (eventos de Twitch) o `powerup` (recompensas).', en: '`eventsub` (Twitch events) or `powerup` (rewards).' }),
  overlayVariable('EVENT.username', ['event'], { es: 'El usuario que generó el evento.', en: 'The user who caused the event.' }),
  overlayVariable('EVENT.message', ['event'], { es: 'El mensaje del evento, si tiene.', en: 'The event\'s message, if it has one.' }),
  overlayVariable('EVENT.<field>', ['event'], {
    es: 'Otro campo del evento. Elige la variable y escribe el nombre del campo.',
    en: 'Another field of the event. Pick the variable and type the field name.',
  }, { insert: '{EVENT.}' }),
  overlayVariable('DATA.<field>', BOTH, {
    es: 'Otro campo de los datos: los que Twitch manda y no están en la lista, o el JSON que recibió el comando. Elige la variable y escribe la ruta, con puntos.',
    en: 'Another field of the data: those Twitch sends that are not listed, or the JSON the command received. Pick the variable and type the path, with dots.',
  }, { insert: '{DATA.}', example: '{DATA.reward.title}' }),
  overlayVariable('OVERLAY_HOST', BOTH, { es: 'El host del overlay, sin puerto (`localhost`): el `parent` que piden los clips embebidos de Twitch.', en: 'The overlay\'s host, without the port (`localhost`): the `parent` Twitch clip embeds ask for.' }, { example: 'https://clips.twitch.tv/embed?clip={ENDPOINT_RESPONSE.data.0.id}&parent={OVERLAY_HOST}' }),
];

const dataField = (field: string, description: Localized): OverlayVariable => overlayVariable(`DATA.${field}`, BOTH, description);

/**
 * The variables of one overlay trigger, written out: the fields of {DATA...} of its event or the
 * arguments of its command.
 */
export const overlayVariablesFor = (
  trigger: { sourceType: 'command' | 'builtin' } | { sourceType: 'eventsub' | 'powerup'; eventKey: string },
  commandArguments: string[] = [],
  endpointFields: string[] = [],
): OverlayVariable[] => {
  if (trigger.sourceType === 'command' || trigger.sourceType === 'builtin') {
    const own = OVERLAY_VARIABLES.filter((entry) => entry.sources.includes('command'));
    // The paths the command's templates already use come first, ready to insert.
    const endpoint = endpointFields.map((path) => overlayVariable(`ENDPOINT_RESPONSE.${path}`, ['command'], {
      es: 'Un campo de la respuesta de la request que ya usa este comando (o uno que llama).',
      en: 'A field of the request\'s answer this command (or one it calls) already uses.',
    }));
    const data = commandArguments.length
      ? commandArguments.map((name) => dataField(name, { es: `El argumento \`${name}\` del comando, con su valor por defecto si no se escribió.`, en: `The command's \`${name}\` argument, with its default value when it was not typed.` }))
      : [dataField('input', { es: 'El texto que recibió el comando (no tiene argumentos).', en: 'The text the command received (it has no arguments).' })];
    return [...own, ...endpoint, ...data];
  }
  const own = OVERLAY_VARIABLES.filter((entry) => entry.sources.includes('event'));
  const fields = 'eventKey' in trigger ? fieldsOf(trigger.sourceType, trigger.eventKey) : [];
  return [...own, ...fields.map(({ path, description }) => dataField(path, description))];
};

/** A field a template can read with a dot: letters, numbers, _ and -. */
const READABLE_FIELD = /^[A-Za-z0-9_-]+$/;
const ITEM_FIELDS_SKIPPED = new Set(['key', 'value', 'timestamp']);

/**
 * The channel's own lists as ready-to-insert variables, after the generic LIST: for each list its values,
 * keys, one item by key, whether it is open, and every other field its items have.
 */
export const channelListEntries = (lists: Array<{ name: string; items: Array<Record<string, unknown>> }>): ReferenceEntry[] => (
  lists.flatMap(({ name, items }) => {
    const entry = (path: string, description: Localized): ReferenceEntry => ({
      name: `LIST.${name}.${path}`, insert: `{LIST.${name}.${path}}`, contexts: EVERYWHERE, description, page: 'lists', anchor: 'read',
    });
    const fields = [...new Set(items.flatMap(Object.keys))].filter((field) => !ITEM_FIELDS_SKIPPED.has(field) && READABLE_FIELD.test(field));
    return [
      entry('value', { es: `Los valores de la lista \`${name}\`, en orden.`, en: `Every value of the \`${name}\` list, in order.` }),
      entry('key', { es: `Las claves de la lista \`${name}\`, en orden.`, en: `Every key of the \`${name}\` list, in order.` }),
      entry('find().value', {
        es: `Un elemento de \`${name}\` por su clave: escríbela entre los paréntesis y cambia \`value\` por el campo que quieras.`,
        en: `One item of \`${name}\` by its key: type it between the parentheses and change \`value\` to the field you want.`,
      }),
      entry('ison', { es: `\`true\` si la lista \`${name}\` está abierta.`, en: `\`true\` while the \`${name}\` list is open.` }),
      ...fields.map((field) => entry(field, {
        es: `El campo \`${field}\` de cada elemento de \`${name}\`, en orden.`,
        en: `The \`${field}\` field of every item of \`${name}\`, in order.`,
      })),
    ];
  })
);
