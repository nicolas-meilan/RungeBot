import type { Command, CreateCommand } from '@runge-bot/contracts/channels';
import type { DocsLanguage as Language } from '../../docs/model';

export const TWITCH_PRESET_GROUPS = ['stream', 'info', 'community', 'moderation'] as const;
export type TwitchPresetGroup = typeof TWITCH_PRESET_GROUPS[number];

/** A ready-made command that uses the Twitch API, with the subcommands it calls. */
export interface TwitchPreset {
  id: string;
  group: TwitchPresetGroup;
  command: CreateCommand;
  subcommands: CreateCommand[];
  /** Its requests act as the bot, so the bot must be a moderator of the channel. */
  needsBotMod?: boolean;
}

/** Whose token a request uses: the broadcaster's (USER) or the bot's. */
type TokenOwner = 'USER' | 'BOT';

const BROADCASTER = 'broadcaster_id={TWITCH_BROADCASTER_ID}';
const AS_BOT = `${BROADCASTER}&moderator_id={TWITCH_BOT_USER_ID}`;
/** Everything typed after the command: unlike an argument, it may contain the separator (/). */
const TYPED_TEXT = '{VALUE}';

const request = (token: TokenOwner, method: string, path: string, error: string, body?: Record<string, unknown>) => ({
  method,
  url: `https://api.twitch.tv/helix/${path}`,
  headers: { Authorization: `Bearer {TWITCH_${token}_ACCESS_TOKEN}`, 'Client-Id': '{TWITCH_APP_CLIENT_ID}' },
  ...(body ? { body } : {}),
  error,
});

const EVERYONE = ['BASIC'];
const MODS = ['MOD'];
const ONLY_BROADCASTER: string[] = [];

/** Every Twitch preset, with its names, arguments, and messages in that language. */
export const twitchPresets = (language: Language): TwitchPreset[] => {
  const say = (spanish: string, english: string) => (language === 'es' ? spanish : english);
  const failed = (spanish: string, english: string) => `${say(spanish, english)} (error {ENDPOINT_ERROR.status})`;
  const since = (date: string) => `{compareDate=({${date}}, {TIMESTAMP}, ${language})}`;

  const user = say('usuario', 'user');
  const game = say('juego', 'game');
  const code = say('codigo', 'code');
  const description = say('descripcion', 'description');
  const seconds = say('segundos', 'seconds');

  const gameId: CreateCommand = {
    aliases: [say('idjuego', 'gameid')],
    description: say('Busca internamente el ID de una categoría de Twitch.', 'Looks up a Twitch category ID internally.'),
    isSubcommand: true,
    definition: {
      response: '{ENDPOINT_RESPONSE.data.0.id}',
      request: request('BOT', 'GET', `games?name={${game}}`, say('No encontré la categoría {juego}', 'Could not find the category {game}')),
    },
  };
  const userId: CreateCommand = {
    aliases: [say('idusuario', 'userid')],
    description: say('Busca internamente el ID de un usuario de Twitch.', 'Looks up a Twitch user ID internally.'),
    isSubcommand: true,
    definition: {
      // "unknown" is not an ID: Twitch refuses it, and the command that asked answers with its own error.
      response: '{if=({ENDPOINT_RESPONSE.data.0.id} == void / unknown / {ENDPOINT_RESPONSE.data.0.id})}',
      request: request('BOT', 'GET', `users?login={username=({${user}})}`, 'unknown'),
    },
  };
  const makeClip: CreateCommand = {
    aliases: [say('crearclip', 'makeclip')],
    description: say('Crea el clip.', 'Creates the clip.'),
    isSubcommand: true,
    definition: {
      response: '🎬 Clip: https://clips.twitch.tv/{ENDPOINT_RESPONSE.data.0.id}',
      request: request('BOT', 'POST', `clips?${BROADCASTER}`, failed('No pude crear el clip', 'Could not create the clip')),
    },
  };

  const call = (subcommand: CreateCommand, argument: string) => `{command=(!${subcommand.aliases[0]} {${argument}})}`;
  const theUser = call(userId, user);

  return [
    {
      id: 'title',
      group: 'stream',
      subcommands: [],
      command: {
        aliases: [say('titulo', 'title')],
        description: say('Cambia el título del stream.', 'Changes the stream title.'),
        allowedRoles: MODS,
        definition: {
          response: `${say('✏️ Título nuevo', '✏️ New title')}: ${TYPED_TEXT}`,
          request: request('USER', 'PATCH', `channels?${BROADCASTER}`, failed('No pude cambiar el título', 'Could not change the title'), { title: TYPED_TEXT }),
        },
      },
    },
    {
      id: 'category',
      group: 'stream',
      subcommands: [gameId],
      command: {
        aliases: language === 'es' ? ['juego', 'categoria'] : ['game', 'category'],
        description: say('Cambia la categoría del stream.', 'Changes the stream category.'),
        allowedRoles: MODS,
        definition: {
          response: say('🎮 Categoría nueva: {juego}', '🎮 New category: {game}'),
          request: request('USER', 'PATCH', `channels?${BROADCASTER}`, failed('No pude cambiar la categoría', 'Could not change the category'), { game_id: call(gameId, game) }),
        },
      },
    },
    {
      id: 'tags',
      group: 'stream',
      subcommands: [],
      command: {
        aliases: ['tags'],
        description: say('Reemplaza los tags del stream (separados por comas, sin espacios dentro de cada uno).', 'Replaces the stream tags (separated by commas, no spaces inside each one).'),
        allowedRoles: MODS,
        definition: {
          response: say('🏷️ Tags nuevos: {tags}', '🏷️ New tags: {tags}'),
          request: request('USER', 'PATCH', `channels?${BROADCASTER}`, failed('No pude cambiar los tags', 'Could not change the tags'), { tags: '{split=({tags}, ",")}' }),
        },
      },
    },
    {
      id: 'language',
      group: 'stream',
      subcommands: [],
      command: {
        aliases: [say('idioma', 'language')],
        description: say('Cambia el idioma del stream por su código de dos letras, como es o en.', 'Changes the stream language by its two-letter code, such as en or es.'),
        allowedRoles: MODS,
        definition: {
          response: say('🌐 Idioma nuevo: {codigo}', '🌐 New language: {code}'),
          request: request('USER', 'PATCH', `channels?${BROADCASTER}`, failed('No pude cambiar el idioma', 'Could not change the language'), { broadcaster_language: `{${code}}` }),
        },
      },
    },
    {
      id: 'marker',
      group: 'stream',
      subcommands: [],
      command: {
        aliases: [say('marcador', 'marker')],
        description: say('Pone un marcador en el video del stream, con una descripción opcional.', 'Adds a marker to the stream video, with an optional description.'),
        allowedRoles: MODS,
        definition: {
          optionalArguments: [description],
          response: say('📍 Marcador agregado', '📍 Marker added'),
          request: request(
            'USER', 'POST', 'streams/markers',
            failed('No pude poner el marcador: el stream tiene que estar en vivo y guardar sus videos', 'Could not add the marker: the stream must be live and store its videos'),
            { user_id: '{TWITCH_BROADCASTER_ID}', description: `{${description}}` },
          ),
        },
      },
    },
    {
      id: 'clip',
      group: 'stream',
      subcommands: [makeClip],
      command: {
        aliases: ['clip'],
        description: say('Crea un clip del momento, si el stream está en vivo.', 'Clips the moment, while the stream is live.'),
        allowedRoles: ['SUBSCRIPTOR', 'VIP', 'MOD'],
        definition: {
          response: `{if=({STREAM_IS_ONLINE} == true / {command=(!${makeClip.aliases[0]})} / ${say('El stream está offline: no hay nada para clipear', 'The stream is offline: there is nothing to clip')})}`,
        },
      },
    },
    {
      id: 'playing',
      group: 'info',
      subcommands: [],
      command: {
        aliases: [say('jugando', 'playing')],
        description: say('Muestra la categoría y el título del stream.', 'Shows the stream category and title.'),
        allowedRoles: EVERYONE,
        definition: {
          response: '🎮 {ENDPOINT_RESPONSE.data.0.game_name}: {ENDPOINT_RESPONSE.data.0.title}',
          request: request('BOT', 'GET', `channels?${BROADCASTER}`, failed('No pude consultar el stream', 'Could not check the stream')),
        },
      },
    },
    {
      id: 'uptime',
      group: 'info',
      subcommands: [],
      command: {
        aliases: ['uptime'],
        description: say('Muestra hace cuánto está en vivo el stream.', 'Shows how long the stream has been live.'),
        allowedRoles: EVERYONE,
        definition: {
          response: `{if=({ENDPOINT_RESPONSE.data.0.started_at} == void / ${say('El stream está offline', 'The stream is offline')} / ${say('🔴 En vivo desde hace', '🔴 Live for')} ${since('ENDPOINT_RESPONSE.data.0.started_at')})}`,
          request: request('BOT', 'GET', 'streams?user_id={TWITCH_BROADCASTER_ID}', failed('No pude consultar el stream', 'Could not check the stream')),
        },
      },
    },
    {
      id: 'viewers',
      group: 'info',
      subcommands: [],
      command: {
        aliases: ['viewers'],
        description: say('Muestra cuántas personas están viendo el stream.', 'Shows how many people are watching the stream.'),
        allowedRoles: EVERYONE,
        definition: {
          response: `{if=({ENDPOINT_RESPONSE.data.0.started_at} == void / ${say('El stream está offline', 'The stream is offline')} / 👀 ${say('Espectadores', 'Viewers')}: {ENDPOINT_RESPONSE.data.0.viewer_count})}`,
          request: request('BOT', 'GET', 'streams?user_id={TWITCH_BROADCASTER_ID}', failed('No pude consultar el stream', 'Could not check the stream')),
        },
      },
    },
    {
      id: 'followers',
      group: 'info',
      subcommands: [],
      command: {
        aliases: [say('seguidores', 'followers')],
        description: say('Muestra cuántos seguidores tiene el canal.', 'Shows how many followers the channel has.'),
        allowedRoles: EVERYONE,
        definition: {
          response: `💜 ${say('Seguidores', 'Followers')}: {ENDPOINT_RESPONSE.total}`,
          request: request('USER', 'GET', `channels/followers?${BROADCASTER}&first=1`, failed('No pude consultar los seguidores', 'Could not check the followers')),
        },
      },
    },
    {
      id: 'followage',
      group: 'info',
      subcommands: [],
      command: {
        aliases: ['followage'],
        description: say('Muestra cuánto tiempo llevas siguiendo este canal.', 'Shows how long you have followed this channel.'),
        allowedRoles: EVERYONE,
        definition: {
          response: `{if=({USER.isBroadcaster} == true / ${say(
            '¡Eres quien creó el canal, no puedes seguirte a ti mismo! 😄', 'You own this channel, so you cannot follow yourself! 😄',
          )} / {if=({ENDPOINT_RESPONSE.data.0.followed_at} == void / ${say(
            '@{USER.username} todavía no sigue este canal.', '@{USER.username} is not following this channel yet.',
          )} / ${say('💜 ¡@{USER.username} sigue a @{BROADCASTER} desde hace', '💜 @{USER.username} has followed @{BROADCASTER} for')} ${since('ENDPOINT_RESPONSE.data.0.followed_at')}! ${say(
            'Gracias por ser parte de la comunidad.', 'Thanks for being part of the community.',
          )})})}`,
          request: request('USER', 'GET', `channels/followers?${BROADCASTER}&user_id={USER.id}`, failed('No pude consultar el followage', 'Could not check the followage')),
        },
      },
    },
    {
      id: 'followage-of',
      group: 'info',
      subcommands: [userId],
      command: {
        aliases: [say('followagede', 'followageof')],
        description: say('Muestra hace cuánto sigue el canal otra persona.', 'Shows how long someone else has followed the channel.'),
        allowedRoles: EVERYONE,
        definition: {
          response: `{if=({ENDPOINT_RESPONSE.data.0.followed_at} == void / ${say('{usuario} no sigue este canal.', '{user} is not following this channel.')} / ${say('💜 {usuario} sigue el canal desde hace', '💜 {user} has followed the channel for')} ${since('ENDPOINT_RESPONSE.data.0.followed_at')})}`,
          request: request('USER', 'GET', `channels/followers?${BROADCASTER}&user_id=${theUser}`, failed('No pude consultar el followage de {usuario}', 'Could not check the followage of {user}')),
        },
      },
    },
    {
      id: 'account-age',
      group: 'info',
      subcommands: [],
      command: {
        aliases: [say('cuenta', 'accountage')],
        description: say('Muestra hace cuánto existe tu cuenta de Twitch.', 'Shows how old your Twitch account is.'),
        allowedRoles: EVERYONE,
        definition: {
          response: `${say('🎂 La cuenta de @{USER.username} existe desde hace', '🎂 The account of @{USER.username} has existed for')} ${since('ENDPOINT_RESPONSE.data.0.created_at')}`,
          request: request('BOT', 'GET', 'users?id={USER.id}', failed('No pude consultar la cuenta', 'Could not check the account')),
        },
      },
    },
    {
      id: 'subs',
      group: 'info',
      subcommands: [],
      command: {
        aliases: ['subs'],
        description: say('Muestra cuántas suscripciones tiene el canal.', 'Shows how many subscriptions the channel has.'),
        allowedRoles: MODS,
        definition: {
          response: `⭐ ${say('Suscripciones', 'Subscriptions')}: {ENDPOINT_RESPONSE.total}`,
          request: request('USER', 'GET', `subscriptions?${BROADCASTER}&first=1`, failed('No pude consultar las suscripciones', 'Could not check the subscriptions')),
        },
      },
    },
    {
      id: 'my-sub',
      group: 'info',
      subcommands: [],
      command: {
        aliases: [say('misub', 'mysub')],
        description: say('Muestra si tienes una suscripción al canal, y de qué tier.', 'Shows whether you are subscribed to the channel, and your tier.'),
        allowedRoles: EVERYONE,
        definition: {
          response: `{if=({ENDPOINT_RESPONSE.data.0.tier} == void / ${say(
            '@{USER.username}, no tienes una suscripción a este canal.', '@{USER.username}, you are not subscribed to this channel.',
          )} / ${say('⭐ @{USER.username} tiene una suscripción de tier', '⭐ @{USER.username} is subscribed at tier')} {math=({ENDPOINT_RESPONSE.data.0.tier} / 1000)})}`,
          request: request('USER', 'GET', `subscriptions?${BROADCASTER}&user_id={USER.id}`, failed('No pude consultar tu suscripción', 'Could not check your subscription')),
        },
      },
    },
    {
      id: 'top-bits',
      group: 'info',
      subcommands: [],
      command: {
        aliases: ['topbits'],
        description: say('Muestra las 5 personas que más bits mandaron.', 'Shows the 5 people who cheered the most bits.'),
        allowedRoles: EVERYONE,
        definition: {
          response: `{if=({ENDPOINT_RESPONSE.data.0.user_name} == void / ${say('Todavía nadie mandó bits.', 'Nobody has cheered bits yet.')} / 💎 Top bits: {sortlist=({ENDPOINT_RESPONSE.data.user_name}, {ENDPOINT_RESPONSE.data.score}, ", ", desc, number, numbered)})}`,
          request: request('USER', 'GET', 'bits/leaderboard?count=5', failed('No pude consultar los bits', 'Could not check the bits')),
        },
      },
    },
    {
      id: 'top-clip',
      group: 'info',
      subcommands: [],
      command: {
        aliases: [say('mejorclip', 'topclip')],
        description: say('Muestra el clip más visto del canal.', 'Shows the most viewed clip of the channel.'),
        allowedRoles: EVERYONE,
        definition: {
          response: `{if=({ENDPOINT_RESPONSE.data.0.url} == void / ${say('El canal todavía no tiene clips.', 'The channel has no clips yet.')} / 🎬 {ENDPOINT_RESPONSE.data.0.title}: {ENDPOINT_RESPONSE.data.0.url})}`,
          request: request('BOT', 'GET', `clips?${BROADCASTER}&first=1`, failed('No pude consultar los clips', 'Could not check the clips')),
        },
      },
    },
    {
      id: 'last-vod',
      group: 'info',
      subcommands: [],
      command: {
        aliases: [say('ultimovod', 'lastvod')],
        description: say('Muestra el video del último stream.', 'Shows the video of the last stream.'),
        allowedRoles: EVERYONE,
        definition: {
          response: `{if=({ENDPOINT_RESPONSE.data.0.url} == void / ${say('El canal no tiene streams guardados.', 'The channel has no stored streams.')} / 📺 {ENDPOINT_RESPONSE.data.0.title}: {ENDPOINT_RESPONSE.data.0.url})}`,
          request: request('BOT', 'GET', 'videos?user_id={TWITCH_BROADCASTER_ID}&type=archive&first=1', failed('No pude consultar los videos', 'Could not check the videos')),
        },
      },
    },
    {
      id: 'next-stream',
      group: 'info',
      subcommands: [],
      command: {
        aliases: [say('proximostream', 'nextstream')],
        description: say('Muestra cuánto falta para el próximo stream de la agenda de Twitch.', 'Shows how long until the next stream in the Twitch schedule.'),
        allowedRoles: EVERYONE,
        definition: {
          response: `{if=({ENDPOINT_RESPONSE.data.segments.0.start_time} == void / ${say('No hay streams en la agenda.', 'There are no scheduled streams.')} / ${say('📅 Próximo stream en', '📅 Next stream in')} ${since('ENDPOINT_RESPONSE.data.segments.0.start_time')}: {ENDPOINT_RESPONSE.data.segments.0.title})}`,
          request: request(
            'BOT', 'GET', `schedule?${BROADCASTER}&first=1`,
            `{if=({ENDPOINT_ERROR.status} == 404 / ${say('No hay streams en la agenda.', 'There are no scheduled streams.')} / ${failed('No pude consultar la agenda', 'Could not check the schedule')})}`,
          ),
        },
      },
    },
    {
      id: 'shoutout-text',
      group: 'community',
      subcommands: [userId],
      command: {
        aliases: ['so'],
        description: say('Recomienda otro canal en el chat, con su última categoría.', 'Recommends another channel in the chat, with its last category.'),
        allowedRoles: MODS,
        definition: {
          response: say(
            '💜 Sigan a {ENDPOINT_RESPONSE.data.0.broadcaster_name} en https://twitch.tv/{ENDPOINT_RESPONSE.data.0.broadcaster_login} (última categoría: {ENDPOINT_RESPONSE.data.0.game_name})',
            '💜 Go follow {ENDPOINT_RESPONSE.data.0.broadcaster_name} at https://twitch.tv/{ENDPOINT_RESPONSE.data.0.broadcaster_login} (last category: {ENDPOINT_RESPONSE.data.0.game_name})',
          ),
          request: request('BOT', 'GET', `channels?broadcaster_id=${theUser}`, failed('No encontré el canal {usuario}', 'Could not find the channel {user}')),
        },
      },
    },
    {
      id: 'vip',
      group: 'community',
      subcommands: [userId],
      command: {
        aliases: ['vip'],
        description: say('Da VIP a una persona.', 'Gives someone VIP.'),
        allowedRoles: ONLY_BROADCASTER,
        definition: {
          response: say('👑 {usuario} ahora es VIP', '👑 {user} is now VIP'),
          request: request('USER', 'POST', `channels/vips?${BROADCASTER}&user_id=${theUser}`, failed('No pude darle VIP a {usuario}', 'Could not give VIP to {user}')),
        },
      },
    },
    {
      id: 'unvip',
      group: 'community',
      subcommands: [userId],
      command: {
        aliases: ['unvip'],
        description: say('Le saca el VIP a una persona.', 'Removes someone\'s VIP.'),
        allowedRoles: ONLY_BROADCASTER,
        definition: {
          response: say('{usuario} ya no es VIP', '{user} is no longer VIP'),
          request: request('USER', 'DELETE', `channels/vips?${BROADCASTER}&user_id=${theUser}`, failed('No pude sacarle el VIP a {usuario}', 'Could not remove the VIP of {user}')),
        },
      },
    },
    {
      id: 'vips',
      group: 'community',
      subcommands: [],
      command: {
        aliases: ['vips'],
        description: say('Lista los VIPs del canal (hasta 100).', 'Lists the VIPs of the channel (up to 100).'),
        allowedRoles: MODS,
        definition: {
          response: `{if=({ENDPOINT_RESPONSE.data.0.user_name} == void / ${say('El canal no tiene VIPs.', 'The channel has no VIPs.')} / 👑 VIPs: {join=({ENDPOINT_RESPONSE.data.user_name}, ", ")})}`,
          request: request('USER', 'GET', `channels/vips?${BROADCASTER}&first=100`, failed('No pude consultar los VIPs', 'Could not check the VIPs')),
        },
      },
    },
    {
      id: 'timeout',
      group: 'moderation',
      subcommands: [userId],
      needsBotMod: true,
      command: {
        aliases: ['timeout'],
        description: say('Le da un timeout a una persona por los segundos que digas.', 'Times someone out for the seconds you say.'),
        allowedRoles: MODS,
        definition: {
          response: say('⏳ {usuario} tiene un timeout de {segundos} segundos', '⏳ {user} is timed out for {seconds} seconds'),
          request: request('BOT', 'POST', `moderation/bans?${AS_BOT}`, failed('No pude darle un timeout a {usuario}', 'Could not time out {user}'), {
            data: { user_id: theUser, duration: `{math=({${seconds}})}` },
          }),
        },
      },
    },
    {
      id: 'ban',
      group: 'moderation',
      subcommands: [userId],
      needsBotMod: true,
      command: {
        aliases: ['ban'],
        description: say('Banea a una persona del chat.', 'Bans someone from the chat.'),
        allowedRoles: MODS,
        definition: {
          response: say('🔨 {usuario} tiene un ban', '🔨 {user} is banned'),
          request: request('BOT', 'POST', `moderation/bans?${AS_BOT}`, failed('No pude banear a {usuario}', 'Could not ban {user}'), { data: { user_id: theUser } }),
        },
      },
    },
    {
      id: 'unban',
      group: 'moderation',
      subcommands: [userId],
      needsBotMod: true,
      command: {
        aliases: ['unban'],
        description: say('Saca el ban o el timeout de una persona.', 'Lifts someone\'s ban or timeout.'),
        allowedRoles: MODS,
        definition: {
          response: say('✅ {usuario} puede volver a escribir', '✅ {user} can chat again'),
          request: request('BOT', 'DELETE', `moderation/bans?${AS_BOT}&user_id=${theUser}`, failed('No pude sacarle el ban a {usuario}', 'Could not unban {user}')),
        },
      },
    },
  ];
};

/** The preset with that id, which must exist. */
export const twitchPreset = (language: Language, id: string): TwitchPreset => {
  const preset = twitchPresets(language).find((each) => each.id === id);
  if (!preset) throw new Error(`Unknown Twitch preset "${id}".`);
  return preset;
};

/** How a command calls a subcommand: the alias, then its arguments or the end. */
const referenceTo = (alias: string) => new RegExp(`\\(!${alias}(?=[\\s)])`, 'gi');

/** Whether a command calls the subcommand with that alias. */
export const callsSubcommand = (command: CreateCommand, alias: string): boolean => referenceTo(alias).test(JSON.stringify(command.definition));

/** Whether a stored command does what the preset's subcommand does, so the preset can call it. */
const isSameSubcommand = (stored: Command, subcommand: CreateCommand): boolean => {
  const read = (definition: Command['definition']) => {
    const { method, url } = (definition.request ?? {}) as { method?: string; url?: string };
    return JSON.stringify([definition.response, method, url]);
  };
  return stored.isSubcommand && read(stored.definition) === read(subcommand.definition);
};

/**
 * The preset for a channel that already has these commands: a subcommand whose name is taken by a
 * different command gets a free name, in the preset's command too.
 */
export const fitTwitchPreset = (preset: TwitchPreset, stored: Command[]): TwitchPreset => {
  let definition = JSON.stringify(preset.command.definition);
  const taken = new Map(stored.flatMap((command) => command.aliases.map((alias) => [alias.toLowerCase(), command] as const)));
  const subcommands = preset.subcommands.map((subcommand) => {
    const name = subcommand.aliases[0]!;
    const isUsable = (alias: string) => {
      const current = taken.get(alias);
      return !current || isSameSubcommand(current, subcommand);
    };
    let alias = name;
    for (let suffix = 2; !isUsable(alias); suffix += 1) alias = `${name}${suffix}`;
    definition = definition.replace(referenceTo(name), `(!${alias}`);
    return { ...subcommand, aliases: [alias] };
  });
  return { ...preset, subcommands, command: { ...preset.command, definition: JSON.parse(definition) as CreateCommand['definition'] } };
};
