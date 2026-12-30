import type { Command, CreateCommand } from '@runge-bot/contracts/channels';
import type { DocsLanguage as Language } from '../../docs/model';

export const TWITCH_PRESET_GROUPS = ['stream', 'info', 'community', 'moderation', 'broadcast'] as const;
export type TwitchPresetGroup = typeof TWITCH_PRESET_GROUPS[number];

/** A ready-made command, nearly always one that uses the Twitch API, with the subcommands it calls. */
export interface TwitchPreset {
  id: string;
  group: TwitchPresetGroup;
  command: CreateCommand;
  subcommands: CreateCommand[];
  /** Its requests act as the bot, so the bot must be a moderator of the channel. */
  needsBotMod?: boolean;
  /** It needs a scope that older logins did not ask for, so the broadcaster may have to log in again. */
  needsNewLogin?: boolean;
}

/** Whose token a request uses: the broadcaster's (USER) or the bot's. */
type TokenOwner = 'USER' | 'BOT';

const BROADCASTER = 'broadcaster_id={TWITCH_BROADCASTER_ID}';
const AS_BROADCASTER = `${BROADCASTER}&moderator_id={TWITCH_BROADCASTER_ID}`;
const AS_BOT = `${BROADCASTER}&moderator_id={TWITCH_BOT_USER_ID}`;
/** Everything typed after the command: unlike an argument, it may contain the separator (/). */
const TYPED_TEXT = '{VALUE}';
/** The sides of a die: what was typed, or 6. */
const SIDES = `{if=(${TYPED_TEXT} == "" / 6 / ${TYPED_TEXT})}`;
/**
 * The ID a lookup found. "unknown" is not an ID: Twitch refuses it, and the command that asked answers
 * with its own error.
 */
const FIRST_ID = '{if=({ENDPOINT_RESPONSE.data.0.id} == void / unknown / {ENDPOINT_RESPONSE.data.0.id})}';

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
      response: FIRST_ID,
      request: request('BOT', 'GET', `games?name={${game}}`, say('No encontré la categoría {juego}', 'Could not find the category {game}')),
    },
  };
  const userId: CreateCommand = {
    aliases: [say('idusuario', 'userid')],
    description: say('Busca internamente el ID de un usuario de Twitch.', 'Looks up a Twitch user ID internally.'),
    isSubcommand: true,
    definition: {
      response: FIRST_ID,
      // Without a login Twitch answers with the token's own account, so a name that cannot be one asks for "-", which it refuses.
      request: request('BOT', 'GET', `users?login={if=({username=({${user}})} == "" / - / {username=({${user}})})}`, 'unknown'),
    },
  };
  const call = (subcommand: CreateCommand, argument: string) => `{command=(!${subcommand.aliases[0]} {${argument}})}`;
  const theUser = call(userId, user);

  const pollId: CreateCommand = {
    aliases: [say('idencuesta', 'pollid')],
    description: say('Busca internamente el ID de la última encuesta.', 'Looks up the ID of the last poll internally.'),
    isSubcommand: true,
    definition: {
      response: FIRST_ID,
      request: request('USER', 'GET', `polls?${BROADCASTER}&first=1`, 'unknown'),
    },
  };
  const predictionId: CreateCommand = {
    aliases: [say('idprediccion', 'predictionid')],
    description: say('Busca internamente el ID de la última predicción.', 'Looks up the ID of the last prediction internally.'),
    isSubcommand: true,
    definition: {
      response: FIRST_ID,
      request: request('USER', 'GET', `predictions?${BROADCASTER}&first=1`, 'unknown'),
    },
  };
  const winner = say('ganadora', 'winner');
  const outcomeId: CreateCommand = {
    aliases: [say('idganadora', 'winnerid')],
    description: say('Busca internamente el ID de la opción 1 o 2 de la última predicción.', 'Looks up the ID of outcome 1 or 2 of the last prediction internally.'),
    isSubcommand: true,
    definition: {
      response: `{if=({${winner}} == 1 / {ENDPOINT_RESPONSE.data.0.outcomes.0.id} / {if=({${winner}} == 2 / {ENDPOINT_RESPONSE.data.0.outcomes.1.id} / unknown)})}`,
      request: request('USER', 'GET', `predictions?${BROADCASTER}&first=1`, 'unknown'),
    },
  };

  /** A preset that needs one of the scopes added with it: older logins do not have them. */
  const recent = (preset: Omit<TwitchPreset, 'needsNewLogin' | 'subcommands'> & { subcommands?: CreateCommand[] }): TwitchPreset => (
    { subcommands: [], ...preset, needsNewLogin: true }
  );

  /** The two commands that turn a chat setting on and off. */
  const chatMode = (
    id: string,
    alias: string,
    texts: { on: string; off: string; onDescription: string; offDescription: string },
    on: Record<string, unknown>,
    off: Record<string, unknown>,
    [method, path]: [string, string] = ['PATCH', 'chat/settings'],
  ): TwitchPreset[] => {
    const error = failed('No pude cambiar el modo del chat', 'Could not change the chat mode');
    return ([[id, alias, texts.onDescription, texts.on, on], [`${id}-off`, `${alias}off`, texts.offDescription, texts.off, off]] as const)
      .map(([presetId, name, description_, response, body]) => recent({
        id: presetId,
        group: 'moderation',
        command: {
          aliases: [name],
          description: description_,
          allowedRoles: MODS,
          definition: { response, request: request('USER', method, `${path}?${AS_BROADCASTER}`, error, body) },
        },
      }));
  };

  const moderationPresets = (): TwitchPreset[] => [
    recent({
      id: 'announcement',
      group: 'community',
      command: {
        aliases: [say('anuncio', 'announce')],
        description: say('Publica un anuncio destacado en el chat.', 'Posts a highlighted announcement in the chat.'),
        allowedRoles: MODS,
        definition: {
          // Twitch shows the announcement itself: the bot has nothing to add.
          response: `{silent=(${TYPED_TEXT})}`,
          request: request('USER', 'POST', `chat/announcements?${AS_BROADCASTER}`, failed('No pude publicar el anuncio', 'Could not post the announcement'), { message: TYPED_TEXT }),
        },
      },
    }),
    recent({
      id: 'shoutout',
      group: 'community',
      subcommands: [userId],
      command: {
        aliases: ['shoutout'],
        description: say('Hace un shoutout oficial de Twitch a otro canal (cada 2 minutos como mucho, en vivo).', 'Gives another channel an official Twitch shoutout (every 2 minutes at most, while live).'),
        allowedRoles: MODS,
        definition: {
          response: say('📣 Shoutout para {usuario}', '📣 Shoutout to {user}'),
          request: request(
            'USER', 'POST', `chat/shoutouts?from_${BROADCASTER}&to_broadcaster_id=${theUser}&moderator_id={TWITCH_BROADCASTER_ID}`,
            failed('No pude hacer el shoutout a {usuario}', 'Could not give {user} a shoutout'),
          ),
        },
      },
    }),
    recent({
      id: 'mod',
      group: 'community',
      subcommands: [userId],
      command: {
        aliases: ['mod'],
        description: say('Nombra moderador a una persona.', 'Makes someone a moderator.'),
        allowedRoles: ONLY_BROADCASTER,
        definition: {
          response: say('🛡️ {usuario} ahora modera el canal', '🛡️ {user} is now a moderator'),
          request: request('USER', 'POST', `moderation/moderators?${BROADCASTER}&user_id=${theUser}`, failed('No pude nombrar moderador a {usuario}', 'Could not make {user} a moderator')),
        },
      },
    }),
    recent({
      id: 'unmod',
      group: 'community',
      subcommands: [userId],
      command: {
        aliases: ['unmod'],
        description: say('Le saca la moderación a una persona.', 'Removes someone as a moderator.'),
        allowedRoles: ONLY_BROADCASTER,
        definition: {
          response: say('{usuario} ya no modera el canal', '{user} is no longer a moderator'),
          request: request('USER', 'DELETE', `moderation/moderators?${BROADCASTER}&user_id=${theUser}`, failed('No pude sacarle la moderación a {usuario}', 'Could not remove {user} as a moderator')),
        },
      },
    }),
    ...chatMode('slow', say('lento', 'slow'), {
      on: say('🐢 Modo lento: un mensaje cada {segundos} segundos', '🐢 Slow mode: one message every {seconds} seconds'),
      off: say('Modo lento desactivado', 'Slow mode off'),
      onDescription: say('Activa el modo lento, con los segundos entre mensajes (de 3 a 120).', 'Turns slow mode on, with the seconds between messages (3 to 120).'),
      offDescription: say('Desactiva el modo lento.', 'Turns slow mode off.'),
    }, { slow_mode: true, slow_mode_wait_time: `{math=({${seconds}})}` }, { slow_mode: false }),
    ...chatMode('followers-only', say('soloseguidores', 'followersonly'), {
      on: say('💜 Chat solo para seguidores de hace {minutos} minutos o más', '💜 Chat only for followers of {minutes} minutes or more'),
      off: say('El chat ya no es solo para seguidores', 'The chat is no longer followers-only'),
      onDescription: say('Deja escribir solo a quienes siguen el canal hace esos minutos (0: cualquier seguidor).', 'Lets only people who have followed for those minutes chat (0: any follower).'),
      offDescription: say('Desactiva el modo solo seguidores.', 'Turns followers-only mode off.'),
    }, { follower_mode: true, follower_mode_duration: `{math=({${say('minutos', 'minutes')}})}` }, { follower_mode: false }),
    ...chatMode('subs-only', say('solosubs', 'subsonly'), {
      on: say('⭐ Chat solo para suscriptores', '⭐ Subscribers-only chat'),
      off: say('El chat ya no es solo para suscriptores', 'The chat is no longer subscribers-only'),
      onDescription: say('Deja escribir solo a los suscriptores.', 'Lets only subscribers chat.'),
      offDescription: say('Desactiva el modo solo suscriptores.', 'Turns subscribers-only mode off.'),
    }, { subscriber_mode: true }, { subscriber_mode: false }),
    ...chatMode('emotes-only', say('soloemotes', 'emotesonly'), {
      on: say('😀 Chat solo con emotes', '😀 Emote-only chat'),
      off: say('El chat ya no es solo con emotes', 'The chat is no longer emote-only'),
      onDescription: say('Deja escribir solo emotes.', 'Allows only emotes in the chat.'),
      offDescription: say('Desactiva el modo solo emotes.', 'Turns emote-only mode off.'),
    }, { emote_mode: true }, { emote_mode: false }),
    ...chatMode('shield', say('escudo', 'shield'), {
      on: say('🛡️ Modo escudo activado', '🛡️ Shield mode on'),
      off: say('Modo escudo desactivado', 'Shield mode off'),
      onDescription: say('Activa el modo escudo de Twitch.', 'Turns Twitch\'s shield mode on.'),
      offDescription: say('Desactiva el modo escudo.', 'Turns shield mode off.'),
    }, { is_active: true }, { is_active: false }, ['PUT', 'moderation/shield_mode']),
    recent({
      id: 'clear-chat',
      group: 'moderation',
      command: {
        aliases: [say('limpiar', 'clearchat')],
        description: say('Borra todos los mensajes del chat.', 'Deletes every message in the chat.'),
        allowedRoles: MODS,
        definition: {
          response: say('🧹 Chat limpio', '🧹 Chat cleared'),
          request: request('USER', 'DELETE', `moderation/chat?${AS_BROADCASTER}`, failed('No pude limpiar el chat', 'Could not clear the chat')),
        },
      },
    }),
    recent({
      id: 'warn',
      group: 'moderation',
      subcommands: [userId],
      command: {
        aliases: [say('advertir', 'warn')],
        description: say('Le manda una advertencia oficial de Twitch a una persona, con el motivo.', 'Sends someone an official Twitch warning, with the reason.'),
        allowedRoles: MODS,
        definition: {
          response: say('⚠️ {usuario}, tienes una advertencia: {motivo}', '⚠️ {user}, you have a warning: {reason}'),
          request: request('USER', 'POST', `moderation/warnings?${AS_BROADCASTER}`, failed('No pude advertir a {usuario}', 'Could not warn {user}'), {
            data: { user_id: theUser, reason: say('{motivo}', '{reason}') },
          }),
        },
      },
    }),
    recent({
      id: 'block-term',
      group: 'moderation',
      command: {
        aliases: [say('bloquearpalabra', 'blockword')],
        description: say('Agrega una palabra o frase a los términos bloqueados del canal.', 'Adds a word or phrase to the blocked terms of the channel.'),
        allowedRoles: MODS,
        definition: {
          response: say('🚫 Término bloqueado', '🚫 Term blocked'),
          request: request('USER', 'POST', `moderation/blocked_terms?${AS_BROADCASTER}`, failed('No pude bloquear el término', 'Could not block the term'), { text: TYPED_TEXT }),
        },
      },
    }),
  ];

  const question = say('pregunta', 'question');
  /** {option1}, {option2}... as Twitch wants the choices of a poll or a prediction. */
  const options = (count: number) => Array.from({ length: count }, (_, index) => ({ title: `{${say('opcion', 'option')}${index + 1}}` }));
  const poll = (id: string, alias: string, count: number) => recent({
    id,
    group: 'broadcast',
    command: {
      aliases: [alias],
      description: say(`Abre una encuesta de 2 minutos con ${count} opciones.`, `Opens a 2-minute poll with ${count} choices.`),
      allowedRoles: MODS,
      definition: {
        response: say('📊 Encuesta abierta: {pregunta}', '📊 Poll open: {question}'),
        request: request('USER', 'POST', 'polls', failed('No pude abrir la encuesta', 'Could not open the poll'), {
          broadcaster_id: '{TWITCH_BROADCASTER_ID}', title: `{${question}}`, choices: options(count), duration: 120,
        }),
      },
    },
  });
  const endPrediction = (
    id: string, alias: string, texts: { description: string; response: string; error: string },
    status: string, subcommands: CreateCommand[], extra: Record<string, unknown> = {},
  ) => recent({
    id,
    group: 'broadcast',
    subcommands,
    command: {
      aliases: [alias],
      description: texts.description,
      allowedRoles: MODS,
      definition: {
        response: texts.response,
        request: request('USER', 'PATCH', 'predictions', texts.error, {
          broadcaster_id: '{TWITCH_BROADCASTER_ID}', id: `{command=(!${predictionId.aliases[0]})}`, status, ...extra,
        }),
      },
    },
  });

  const broadcastPresets = (): TwitchPreset[] => [
    recent({
      id: 'raid',
      group: 'broadcast',
      subcommands: [userId],
      command: {
        aliases: ['raid'],
        description: say('Prepara una raid a otro canal.', 'Starts a raid to another channel.'),
        allowedRoles: ONLY_BROADCASTER,
        definition: {
          response: say('🚀 ¡Nos vamos de raid con {usuario}!', '🚀 We are raiding {user}!'),
          request: request(
            'USER', 'POST', `raids?from_${BROADCASTER}&to_broadcaster_id=${theUser}`,
            failed('No pude iniciar la raid a {usuario}', 'Could not start the raid to {user}'),
          ),
        },
      },
    }),
    recent({
      id: 'cancel-raid',
      group: 'broadcast',
      command: {
        aliases: [say('cancelarraid', 'cancelraid')],
        description: say('Cancela la raid pendiente.', 'Cancels the pending raid.'),
        allowedRoles: ONLY_BROADCASTER,
        definition: {
          response: say('Raid cancelada', 'Raid canceled'),
          request: request('USER', 'DELETE', `raids?${BROADCASTER}`, failed('No pude cancelar la raid', 'Could not cancel the raid')),
        },
      },
    }),
    recent({
      id: 'commercial',
      group: 'broadcast',
      command: {
        aliases: [say('comercial', 'commercial')],
        description: say('Lanza anuncios por los segundos que digas, hasta 180 (afiliados y partners, en vivo).', 'Runs ads for the seconds you say, up to 180 (affiliates and partners, while live).'),
        allowedRoles: ONLY_BROADCASTER,
        definition: {
          response: say('📺 Anuncios en marcha: ya volvemos', '📺 Ads running: we will be right back'),
          request: request('USER', 'POST', 'channels/commercial', failed('No pude lanzar los anuncios', 'Could not run the ads'), {
            broadcaster_id: '{TWITCH_BROADCASTER_ID}', length: `{math=({${seconds}})}`,
          }),
        },
      },
    }),
    recent({
      id: 'next-ad',
      group: 'broadcast',
      command: {
        aliases: [say('proximocomercial', 'nextad')],
        description: say('Muestra cuánto falta para los próximos anuncios.', 'Shows how long until the next ads.'),
        allowedRoles: MODS,
        definition: {
          response: `{if=({ENDPOINT_RESPONSE.data.0.next_ad_at} > 0 / ${say('📺 Próximos anuncios en', '📺 Next ads in')} ${since('ENDPOINT_RESPONSE.data.0.next_ad_at')} / ${say('No hay anuncios programados.', 'There are no scheduled ads.')})}`,
          request: request('USER', 'GET', `channels/ads?${BROADCASTER}`, failed('No pude consultar los anuncios', 'Could not check the ads')),
        },
      },
    }),
    recent({
      id: 'snooze-ad',
      group: 'broadcast',
      command: {
        aliases: [say('posponercomercial', 'snoozead')],
        description: say('Pospone 5 minutos los próximos anuncios.', 'Pushes the next ads back 5 minutes.'),
        allowedRoles: MODS,
        definition: {
          response: say('⏰ Anuncios pospuestos. Te quedan {ENDPOINT_RESPONSE.data.0.snooze_count} postergaciones', '⏰ Ads snoozed. Snoozes left: {ENDPOINT_RESPONSE.data.0.snooze_count}'),
          request: request('USER', 'POST', `channels/ads/schedule/snooze?${BROADCASTER}`, failed('No pude posponer los anuncios', 'Could not snooze the ads')),
        },
      },
    }),
    poll('poll', say('encuesta', 'poll'), 2),
    poll('poll-3', say('encuesta3', 'poll3'), 3),
    recent({
      id: 'end-poll',
      group: 'broadcast',
      subcommands: [pollId],
      command: {
        aliases: [say('terminarencuesta', 'endpoll')],
        description: say('Termina la encuesta en curso (Twitch muestra el resultado).', 'Ends the running poll (Twitch shows the result).'),
        allowedRoles: MODS,
        definition: {
          response: say('📊 Encuesta terminada', '📊 Poll ended'),
          request: request('USER', 'PATCH', 'polls', failed('No pude terminar la encuesta', 'Could not end the poll'), {
            broadcaster_id: '{TWITCH_BROADCASTER_ID}', id: `{command=(!${pollId.aliases[0]})}`, status: 'TERMINATED',
          }),
        },
      },
    }),
    recent({
      id: 'prediction',
      group: 'broadcast',
      command: {
        aliases: [say('prediccion', 'prediction')],
        description: say('Abre una predicción de 2 minutos con 2 opciones.', 'Opens a 2-minute prediction with 2 outcomes.'),
        allowedRoles: MODS,
        definition: {
          response: say('🔮 Predicción abierta: {pregunta}', '🔮 Prediction open: {question}'),
          request: request('USER', 'POST', 'predictions', failed('No pude abrir la predicción', 'Could not open the prediction'), {
            broadcaster_id: '{TWITCH_BROADCASTER_ID}', title: `{${question}}`, outcomes: options(2), prediction_window: 120,
          }),
        },
      },
    }),
    endPrediction('lock-prediction', say('cerrarprediccion', 'lockprediction'), {
      description: say('Cierra las apuestas de la predicción.', 'Stops new predictions.'),
      response: say('🔒 Predicción cerrada: ya no se puede apostar', '🔒 Prediction locked: no more points can go in'),
      error: failed('No pude cerrar la predicción', 'Could not lock the prediction'),
    }, 'LOCKED', [predictionId]),
    endPrediction('resolve-prediction', say('resolverprediccion', 'resolveprediction'), {
      description: say('Paga la predicción a la opción ganadora: 1 o 2.', 'Pays the prediction out to the winning outcome: 1 or 2.'),
      response: say('🏆 Predicción resuelta: ganó la opción {ganadora}', '🏆 Prediction resolved: outcome {winner} won'),
      error: failed('No pude resolver la predicción', 'Could not resolve the prediction'),
    }, 'RESOLVED', [predictionId, outcomeId], { winning_outcome_id: call(outcomeId, winner) }),
    endPrediction('cancel-prediction', say('cancelarprediccion', 'cancelprediction'), {
      description: say('Cancela la predicción y devuelve los puntos.', 'Cancels the prediction and refunds the points.'),
      response: say('Predicción cancelada: los puntos vuelven a cada uno', 'Prediction canceled: everyone gets their points back'),
      error: failed('No pude cancelar la predicción', 'Could not cancel the prediction'),
    }, 'CANCELED', [predictionId]),
  ];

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
      subcommands: [],
      command: {
        aliases: ['clip'],
        description: say('Crea un clip del momento, con el stream en vivo.', 'Clips the moment, while the stream is live.'),
        allowedRoles: ['SUBSCRIPTOR', 'VIP', 'MOD'],
        definition: {
          // Twitch answers before the clip can be watched: a link opened too soon does not work.
          response: say(
            '🎬⏳ Creando el clip: en 20 segundos les paso el link{delay=(20 / 🎬 Clip: https://clips.twitch.tv/{ENDPOINT_RESPONSE.data.0.id})}',
            '🎬⏳ Making the clip: the link is coming in 20 seconds{delay=(20 / 🎬 Clip: https://clips.twitch.tv/{ENDPOINT_RESPONSE.data.0.id})}',
          ),
          // 404: the channel is not live.
          request: request('BOT', 'POST', `clips?${BROADCASTER}`, `{if=({ENDPOINT_ERROR.status} == 404 / ${say(
            'Twitch solo deja crear clips con el stream en vivo', 'Twitch only makes clips while the stream is live',
          )} / ${failed('No pude crear el clip', 'Could not create the clip')})}`),
        },
      },
    },
    {
      id: 'playing',
      group: 'info',
      subcommands: [],
      command: {
        aliases: language === 'es' ? ['jugando', 'categoriaactual'] : ['playing', 'currentcategory'],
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
      id: 'marry-kill',
      group: 'community',
      subcommands: [],
      needsNewLogin: true,
      command: {
        aliases: [say('destino', 'destiny')],
        description: say('Elige al azar, entre quienes están en el chat, con quién te casas, a quién matas y con quién tienes una aventura.', 'Picks at random, among those in the chat, who you marry, who you kill, and who you have a fling with.'),
        allowedRoles: EVERYONE,
        definition: {
          response: say(
            '{if=({CHATTERS.count} < 3 / Hacen falta al menos 3 personas más en el chat / {USER.displayName} se casa con {randomunique=({CHATTERS.displayName})} 💍, mata a {randomunique=({CHATTERS.displayName})} 🔪 y tiene una aventura con {randomunique=({CHATTERS.displayName})} 🔥)}',
            '{if=({CHATTERS.count} < 3 / It takes at least 3 more people in the chat / {USER.displayName} marries {randomunique=({CHATTERS.displayName})} 💍, kills {randomunique=({CHATTERS.displayName})} 🔪, and has a fling with {randomunique=({CHATTERS.displayName})} 🔥)}',
          ),
        },
      },
    },
    {
      id: 'dice',
      group: 'community',
      subcommands: [],
      command: {
        aliases: [say('dado', 'dice')],
        description: say('Tira un dado de 6 caras, o de las que le pidan (!dado 20).', 'Rolls a die with 6 sides, or as many as asked for (!dice 20).'),
        allowedRoles: EVERYONE,
        definition: {
          response: `🎲 {USER.displayName} ${say(`tiró un dado de ${SIDES} caras y sacó`, `rolled a ${SIDES}-sided die and got`)} {random=(1,${SIDES})}`,
        },
      },
    },
    {
      id: 'lurk',
      group: 'community',
      subcommands: [],
      command: {
        aliases: ['lurk'],
        description: say('Avisa que te quedas mirando en silencio.', 'Says you are lurking.'),
        allowedRoles: EVERYONE,
        definition: {
          response: say(
            '{random=(👻 {USER.displayName} se queda mirando en silencio. ¡Gracias por estar!, 🍿 {USER.displayName} deja el stream de fondo y se va por palomitas, 🥷 {USER.displayName} desaparece entre las sombras del chat)}',
            '{random=(👻 {USER.displayName} is lurking. Thanks for being here!, 🍿 {USER.displayName} keeps the stream on and goes for popcorn, 🥷 {USER.displayName} vanishes into the shadows of the chat)}',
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
    ...moderationPresets(),
    ...broadcastPresets(),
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

/** What a definition does, to compare two: everything but the text of its request error. */
const behavior = ({ response, argumentSeparator = '/', optionalArguments = [], request }: CreateCommand['definition']): string => {
  const { method, url, headers = {}, body } = (request ?? {}) as { method?: string; url?: string; headers?: Record<string, string>; body?: unknown };
  return JSON.stringify([response, argumentSeparator, optionalArguments, method, url, Object.entries(headers).sort(([first], [second]) => first.localeCompare(second)), body]);
};

/** Whether two commands do the same, whatever their names, descriptions, and roles are. */
export const isSameDefinition = (first: CreateCommand['definition'], second: CreateCommand['definition']): boolean => behavior(first) === behavior(second);

/** Whether the preset can call a stored command as its subcommand: it does the same, for everyone. */
const isSameSubcommand = (stored: Command, subcommand: CreateCommand): boolean => (
  stored.isSubcommand && stored.allowedRoles.includes('BASIC') && isSameDefinition(stored.definition, subcommand.definition)
);

/**
 * A command and its subcommands for a channel that already has these commands: a subcommand the channel
 * has, under any name, is called by that name; a new one whose name is taken gets a free name.
 */
export const fitSubcommands = <T extends Pick<TwitchPreset, 'command' | 'subcommands'>>(preset: T, stored: Command[]): T => {
  const taken = new Set([...stored, preset.command].flatMap(({ aliases }) => aliases.map((alias) => alias.toLowerCase().replace(/^!/, ''))));
  const renamed = new Map<string, string>();
  const subcommands = preset.subcommands.map((subcommand) => {
    const name = subcommand.aliases[0]!;
    const same = stored.filter((command) => isSameSubcommand(command, subcommand));
    let alias = same.some(({ aliases }) => aliases.includes(name)) ? name : same[0]?.aliases[0];
    if (!alias) {
      alias = name;
      for (let suffix = 2; taken.has(alias); suffix += 1) alias = `${name}${suffix}`;
      taken.add(alias);
    }
    renamed.set(name, alias);
    return { ...subcommand, aliases: [alias] };
  });
  // Every name at once, so the new name of one subcommand is never taken for another's old name.
  const definition = JSON.stringify(preset.command.definition)
    .replace(/\(!([a-z0-9_]+)(?=[\s)])/gi, (call, alias: string) => {
      const name = renamed.get(alias.toLowerCase());
      return name ? `(!${name}` : call;
    });
  return { ...preset, subcommands, command: { ...preset.command, definition: JSON.parse(definition) as CreateCommand['definition'] } };
};
