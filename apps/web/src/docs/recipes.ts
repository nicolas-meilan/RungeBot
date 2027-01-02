import type { CreateCommand } from '@runge-bot/contracts/channels';
import { twitchPreset } from '../content/commands/twitchPresets';
import type { CommandRole, CommandStep, DocsLanguage, Recipe } from './model';

/*
 * Complete, working setups. tests/integration/docs/recipes.test.ts creates each one in a channel and
 * replays its conversation: every answer shown here is the one the bot gives.
 */

const TWITCH_HEADERS_USER = { Authorization: 'Bearer {TWITCH_USER_ACCESS_TOKEN}', 'Client-Id': '{TWITCH_APP_CLIENT_ID}' };

const presetStep = ({ aliases, description, allowedRoles, isSubcommand, definition }: CreateCommand): CommandStep => ({
  kind: 'command',
  aliases,
  description,
  response: definition.response,
  ...(allowedRoles && !allowedRoles.includes('BASIC') ? { roles: allowedRoles as CommandRole[] } : {}),
  ...(isSubcommand ? { subcommand: true } : {}),
  ...(definition.request ? { request: definition.request as CommandStep['request'] } : {}),
});

/** The commands of the panel's own Twitch presets, each after the subcommands it calls (once), so a recipe never differs from them. */
const presetSteps = (language: DocsLanguage, ids: string[]): CommandStep[] => {
  const steps = ids.flatMap((id) => {
    const { command, subcommands } = twitchPreset(language, id);
    return [...subcommands, command].map(presetStep);
  });
  return steps.filter(({ aliases }, index) => steps.findIndex((step) => step.aliases[0] === aliases[0]) === index);
};

export const RECIPES: Recipe[] = [
  {
    id: 'groq-chat-ai',
    group: 'basics',
    topics: ['ai'],
    content: {
      es: {
        title: 'Respuestas con IA usando Groq',
        summary: 'Conecta Groq y configura al bot para responder cuando lo mencionan en el chat.',
        steps: [{ kind: 'ai', provider: 'Groq', url: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', trigger: '@botty', language: 'es' }],
        conversation: [{ kind: 'chat', user: 'viewer', message: '@botty, ¿me saludas?', replies: ['@ana, ¡Hola, Ana!'] }],
        notes: [
          'Crea una API key en [GroqCloud](https://console.groq.com/) y guárdala en **Inteligencia Artificial → API key**. La clave es privada, así que la receta no la contiene.',
          'Enciende **Responder en el chat**. Cambia `openai/gpt-oss-120b` por un ID disponible en tu cuenta si hace falta.',
          'Reemplaza `@botty` con el usuario de tu bot. Si dejas vacío el disparador del panel, RungeBot usa automáticamente `@` más el usuario conectado del bot.',
          'Menciona al bot en Twitch y hazle una pregunta. Revisa la [guía de IA](/docs/ai#groq-account) si necesitas crear la clave o solucionar un error.',
        ],
        api: [
          { method: 'GET', url: 'https://api.groq.com/openai/v1/models', status: 200, json: { data: [{ id: 'openai/gpt-oss-120b' }] } },
          { method: 'POST', url: 'https://api.groq.com/openai/v1/chat/completions', status: 200, json: { choices: [{ message: { content: '{"answer":"¡Hola, Ana!","command":null}' } }] } },
        ],
      },
      en: {
        title: 'Chat replies with Groq AI',
        summary: 'Connect Groq and configure the bot to answer when viewers mention it in chat.',
        steps: [{ kind: 'ai', provider: 'Groq', url: 'https://api.groq.com/openai/v1', model: 'openai/gpt-oss-120b', trigger: '@botty', language: 'en' }],
        conversation: [{ kind: 'chat', user: 'viewer', message: '@botty, say hello to me', replies: ['@ana, Hello, Ana!'] }],
        notes: [
          'Create an API key in [GroqCloud](https://console.groq.com/) and save it under **Artificial Intelligence → API key**. The key is private, so the recipe never contains it.',
          'Turn on **Reply in chat**. Change `openai/gpt-oss-120b` to a model ID available to your account if needed.',
          'Replace `@botty` with your bot username. If you leave the trigger blank in the panel, RungeBot automatically uses `@` plus the connected bot username.',
          'Mention the bot on Twitch and ask a question. See the [AI guide](/docs/ai#groq-account) to create a key or troubleshoot an error.',
        ],
        api: [
          { method: 'GET', url: 'https://api.groq.com/openai/v1/models', status: 200, json: { data: [{ id: 'openai/gpt-oss-120b' }] } },
          { method: 'POST', url: 'https://api.groq.com/openai/v1/chat/completions', status: 200, json: { choices: [{ message: { content: '{"answer":"Hello, Ana!","command":null}' } }] } },
        ],
      },
    },
  },
  {
    id: 'greeting',
    group: 'basics',
    topics: ['start', 'commands'],
    content: {
      es: {
        title: 'Un saludo con dos nombres',
        summary: 'El comando más simple: un texto con el nombre de quien lo usa.',
        steps: [
          { kind: 'command', aliases: ['hola', 'buenas'], response: '¡Hola, {USER.displayName}! Qué bueno verte por aquí 💜', description: 'Saluda a quien lo escribe' },
        ],
        conversation: [
          { kind: 'chat', user: 'viewer', message: '!hola', replies: ['¡Hola, Ana! Qué bueno verte por aquí 💜'] },
          { kind: 'chat', user: 'viewer2', message: '!buenas', replies: ['¡Hola, Beto! Qué bueno verte por aquí 💜'] },
        ],
        notes: [
          '`hola` y `buenas` son alias: dos nombres para el mismo comando.',
          '`{USER.displayName}` es el nombre de quien escribió el comando, tal como se ve en el chat.',
        ],
      },
      en: {
        title: 'A greeting with two names',
        summary: 'The simplest command: a text with the name of whoever uses it.',
        steps: [
          { kind: 'command', aliases: ['hello', 'hi'], response: 'Hi, {USER.displayName}! Great to see you here 💜', description: 'Greets whoever types it' },
        ],
        conversation: [
          { kind: 'chat', user: 'viewer', message: '!hello', replies: ['Hi, Ana! Great to see you here 💜'] },
          { kind: 'chat', user: 'viewer2', message: '!hi', replies: ['Hi, Beto! Great to see you here 💜'] },
        ],
        notes: [
          '`hello` and `hi` are aliases: two names for the same command.',
          '`{USER.displayName}` is the name of whoever typed the command, as the chat shows it.',
        ],
      },
    },
  },
  {
    id: 'chat-greeting',
    group: 'basics',
    topics: ['reactions'],
    content: {
      es: {
        title: 'Saludar a quien dice hola',
        summary: 'El bot da la bienvenida cuando alguien saluda en el chat, sin que nadie escriba un comando.',
        steps: [
          { kind: 'reaction', phrases: ['hola', 'buenas', 'buenas noches'], action: '¡Hola, {USER.displayName}! Te damos la bienvenida al stream 💜', cooldown: 30 },
        ],
        conversation: [
          { kind: 'chat', user: 'viewer', message: 'Hola a todos!', replies: ['¡Hola, Ana! Te damos la bienvenida al stream 💜'] },
          { kind: 'chat', user: 'viewer2', message: 'buenas', replies: [] },
        ],
        notes: [
          'Es una [reacción](/docs/reactions), no un comando: responde a mensajes normales que **empiezan** con una de las frases, sin importar mayúsculas ni acentos.',
          'Beto saluda enseguida y el bot no contesta: la reacción espera 30 segundos antes de repetirse. Súbela si tu chat es muy activo.',
          'Agrega los saludos de tu comunidad separados por `/`, por ejemplo `hola / buenas / holi`.',
        ],
      },
      en: {
        title: 'Greet whoever says hi',
        summary: 'The bot welcomes people on its own when they say hi in the chat, without anyone typing a command.',
        steps: [
          { kind: 'reaction', phrases: ['hi', 'hello', 'good evening'], action: 'Hi, {USER.displayName}! Welcome to the stream 💜', cooldown: 30 },
        ],
        conversation: [
          { kind: 'chat', user: 'viewer', message: 'Hi everyone!', replies: ['Hi, Ana! Welcome to the stream 💜'] },
          { kind: 'chat', user: 'viewer2', message: 'hello', replies: [] },
        ],
        notes: [
          'It is a [reaction](/docs/reactions), not a command: it answers normal messages that **start** with one of the phrases, whatever the capitals or accents.',
          'Beto says hello right away and the bot does not answer: the reaction waits 30 seconds before it repeats. Raise it if your chat is very active.',
          'Add the greetings of your community separated by `/`, for example `hi / hello / hey`.',
        ],
      },
    },
  },
  {
    id: 'gg-reaction',
    group: 'basics',
    topics: ['reactions', 'subcommands'],
    content: {
      es: {
        title: 'Festejar cuando el chat dice GG',
        summary: 'Alguien escribe gg y el bot festeja en el chat y en la pantalla, como mucho una vez por minuto.',
        steps: [
          { kind: 'command', aliases: ['gg'], subcommand: true, response: '🏆 ¡GG! Festeja {USER.displayName}', description: 'La alerta de GG' },
          { kind: 'overlay', trigger: { command: 'gg' }, elements: [{ type: 'text', text: '¡GG, {USER.displayName}!', style: 'outline', size: 96, duration: 5 }] },
          { kind: 'reaction', phrases: ['gg', 'buena partida'], action: '{withevent=(!gg)}', cooldown: 60 },
        ],
        conversation: [
          { kind: 'chat', user: 'viewer', message: 'GG', replies: ['🏆 ¡GG! Festeja Ana'], overlay: '«¡GG, Ana!» durante 5 segundos' },
          { kind: 'chat', user: 'viewer2', message: 'gg chat', replies: [] },
        ],
        notes: [
          'Una reacción sola no muestra nada en el overlay. `{withevent=(!gg)}` ejecuta el comando `gg` y además muestra su alerta.',
          '`gg` es un [subcomando](/docs/subcommands): nadie lo puede escribir con `!`, solo lo usa la reacción.',
          'La espera de 60 segundos vale para el mensaje y para la alerta, así nadie puede llenar la pantalla.',
        ],
      },
      en: {
        title: 'Celebrate when the chat says GG',
        summary: 'Someone writes gg and the bot celebrates in the chat and on screen, at most once a minute.',
        steps: [
          { kind: 'command', aliases: ['gg'], subcommand: true, response: '🏆 GG! {USER.displayName} celebrates', description: 'The GG alert' },
          { kind: 'overlay', trigger: { command: 'gg' }, elements: [{ type: 'text', text: 'GG, {USER.displayName}!', style: 'outline', size: 96, duration: 5 }] },
          { kind: 'reaction', phrases: ['gg', 'good game'], action: '{withevent=(!gg)}', cooldown: 60 },
        ],
        conversation: [
          { kind: 'chat', user: 'viewer', message: 'GG', replies: ['🏆 GG! Ana celebrates'], overlay: '“GG, Ana!” for 5 seconds' },
          { kind: 'chat', user: 'viewer2', message: 'gg chat', replies: [] },
        ],
        notes: [
          'A reaction alone shows nothing on the overlay. `{withevent=(!gg)}` runs the `gg` command and also shows its alert.',
          '`gg` is a [subcommand](/docs/subcommands): nobody can type it with `!`, only the reaction uses it.',
          'The 60-second wait covers the message and the alert, so nobody can flood the screen.',
        ],
      },
    },
  },
  {
    id: 'dice',
    group: 'basics',
    topics: ['commands', 'functions', 'defaults'],
    content: {
      es: {
        title: 'Un dado con caras a elección',
        summary: 'Un argumento, un número al azar y un valor por defecto para cuando no mandan nada.',
        steps: [
          { kind: 'command', aliases: ['dado'], response: '🎲 {USER.displayName} tiró un dado de {caras} caras y sacó {random=(1,{caras})}', description: 'Tira un dado' },
          { kind: 'defaults', command: 'dado', field: '$arguments', key: 'VOID_ARGUMENTS', values: { caras: '6' } },
        ],
        conversation: [
          { kind: 'chat', user: 'viewer', message: '!dado', replies: [{ shown: '🎲 Ana tiró un dado de 6 caras y sacó 4', pattern: '^🎲 Ana tiró un dado de 6 caras y sacó [1-6]$' }] },
          { kind: 'chat', user: 'viewer2', message: '!dado 20', replies: [{ shown: '🎲 Beto tiró un dado de 20 caras y sacó 17', pattern: '^🎲 Beto tiró un dado de 20 caras y sacó ([1-9]|1[0-9]|20)$' }] },
        ],
        notes: [
          '`{caras}` está en minúsculas y no es una variable del bot, así que es un **argumento**: lo que se escribe después del comando.',
          '`{random=(1,{caras})}` da un número entero entre 1 y las caras.',
          'El valor por defecto `VOID_ARGUMENTS` dice qué usar cuando el comando llega sin argumentos: 6 caras.',
        ],
      },
      en: {
        title: 'A die with any number of sides',
        summary: 'An argument, a random number, and a default value for when nothing is sent.',
        steps: [
          { kind: 'command', aliases: ['dice'], response: '🎲 {USER.displayName} rolled a {sides}-sided die and got {random=(1,{sides})}', description: 'Rolls a die' },
          { kind: 'defaults', command: 'dice', field: '$arguments', key: 'VOID_ARGUMENTS', values: { sides: '6' } },
        ],
        conversation: [
          { kind: 'chat', user: 'viewer', message: '!dice', replies: [{ shown: '🎲 Ana rolled a 6-sided die and got 4', pattern: '^🎲 Ana rolled a 6-sided die and got [1-6]$' }] },
          { kind: 'chat', user: 'viewer2', message: '!dice 20', replies: [{ shown: '🎲 Beto rolled a 20-sided die and got 17', pattern: '^🎲 Beto rolled a 20-sided die and got ([1-9]|1[0-9]|20)$' }] },
        ],
        notes: [
          '`{sides}` is lowercase and is not a variable of the bot, so it is an **argument**: what is typed after the command.',
          '`{random=(1,{sides})}` gives a whole number between 1 and the sides.',
          'The `VOID_ARGUMENTS` default value says what to use when the command gets no arguments: 6 sides.',
        ],
      },
    },
  },
  {
    id: 'marry-kill',
    group: 'basics',
    topics: ['variables', 'functions'],
    content: {
      es: {
        title: 'Me caso, mato y tengo una aventura con…',
        summary: 'Un juego con tres personas al azar de las que están en el chat, sin repetir.',
        steps: [
          { kind: 'command', aliases: ['destino'], response: '{if=({CHATTERS.count} < 3 / Hacen falta al menos 3 personas más en el chat / {USER.displayName} se casa con {randomunique=({CHATTERS.displayName})} 💍, mata a {randomunique=({CHATTERS.displayName})} 🔪 y tiene una aventura con {randomunique=({CHATTERS.displayName})} 🔥)}', description: 'Con quién te casas, a quién matas y con quién tienes una aventura' },
        ],
        conversation: [{ kind: 'chat', user: 'viewer', message: '!destino', replies: [{ shown: 'Ana se casa con Carla 💍, mata a Beto 🔪 y tiene una aventura con Dani 🔥', pattern: '^Ana se casa con (Beto|Carla|Dani) 💍, mata a (?!\\1)(Beto|Carla|Dani) 🔪 y tiene una aventura con (?!\\1|\\2)(Beto|Carla|Dani) 🔥$' }] }],
        notes: [
          '`{CHATTERS.displayName}` son las personas conectadas al chat, aunque no escriban. No cuenta a quien usó el comando, así que nadie se casa consigo mismo.',
          '`{randomunique=(...)}` elige una al azar y no la vuelve a dar en el mismo mensaje. Con `random` podría salir la misma tres veces.',
          'Si dice que falta gente y no es así, el streamer tiene que cerrar sesión en el panel y volver a entrar: es un permiso nuevo de Twitch.',
        ],
      },
      en: {
        title: 'Marry, kill, and have a fling with…',
        summary: 'A game with three random people of those in the chat, without repeats.',
        steps: [
          { kind: 'command', aliases: ['destiny'], response: '{if=({CHATTERS.count} < 3 / It takes at least 3 more people in the chat / {USER.displayName} marries {randomunique=({CHATTERS.displayName})} 💍, kills {randomunique=({CHATTERS.displayName})} 🔪, and has a fling with {randomunique=({CHATTERS.displayName})} 🔥)}', description: 'Who you marry, who you kill, and who you have a fling with' },
        ],
        conversation: [{ kind: 'chat', user: 'viewer', message: '!destiny', replies: [{ shown: 'Ana marries Carla 💍, kills Beto 🔪, and has a fling with Dani 🔥', pattern: '^Ana marries (Beto|Carla|Dani) 💍, kills (?!\\1)(Beto|Carla|Dani) 🔪, and has a fling with (?!\\1|\\2)(Beto|Carla|Dani) 🔥$' }] }],
        notes: [
          '`{CHATTERS.displayName}` is everyone connected to the chat, even without writing. It leaves out whoever used the command, so nobody marries themselves.',
          '`{randomunique=(...)}` picks one at random and does not give it again in the same message. With `random`, the same one could come out three times.',
          'If it says people are missing and they are not, the broadcaster has to log out of the panel and log in again: it is a new Twitch permission.',
        ],
      },
    },
  },
  {
    id: 'shoutout',
    group: 'basics',
    topics: ['commands', 'requests'],
    presets: ['shoutout-text', 'shoutout'],
    api: [
      { method: 'GET', url: 'https://api.twitch.tv/helix/users', status: 200, json: { data: [{ id: '9001', login: 'beto', display_name: 'Beto' }] } },
      { method: 'GET', url: 'https://api.twitch.tv/helix/channels', status: 200, json: { data: [{ broadcaster_id: '9001', broadcaster_login: 'beto', broadcaster_name: 'Beto', game_name: 'Minecraft' }] } },
      { method: 'POST', url: 'https://api.twitch.tv/helix/chat/shoutouts', status: 204, json: null },
    ],
    content: {
      es: {
        title: 'Comando !so: shoutout con el último juego',
        summary: 'Tus moderadores recomiendan otro canal con !so, que dice a qué jugó por última vez, y con !shoutout hacen el shoutout oficial de Twitch.',
        steps: presetSteps('es', ['shoutout-text', 'shoutout']),
        conversation: [
          { kind: 'chat', user: 'mod', message: '!so @Beto', replies: ['💜 Sigan a Beto en https://twitch.tv/beto (última categoría: Minecraft)'] },
          { kind: 'chat', user: 'mod', message: '!shoutout beto', replies: ['📣 Shoutout para beto'] },
          { kind: 'chat', user: 'viewer', message: '!so @Beto', replies: ['You are not allowed to do that'] },
        ],
        notes: [
          '`!so` es un mensaje de tu bot: le pregunta a Twitch el nombre del canal y su última categoría, y arma el enlace.',
          '`!shoutout` usa el shoutout de Twitch, el que muestra la tarjeta para seguir al canal. Funciona solo en vivo y cada 2 minutos como mucho.',
          'Con `MOD` solo los usan los moderadores (y tú, que siempre puedes). Da igual si escriben `@Beto` o `beto`.',
          'Si solo quieres el enlace, sin consultar a Twitch, alcanza con esta respuesta: `📣 Vayan a seguir a @{username=({canal})}: twitch.tv/{username=({canal})} 💜`.',
          'Los mensajes fijos del bot, como el de permiso denegado, están en inglés.',
        ],
      },
      en: {
        title: '!so command: shoutout with the last game played',
        summary: 'Your moderators recommend another channel with !so, which says what it last played, and give Twitch\'s official shoutout with !shoutout.',
        steps: presetSteps('en', ['shoutout-text', 'shoutout']),
        conversation: [
          { kind: 'chat', user: 'mod', message: '!so @Beto', replies: ['💜 Go follow Beto at https://twitch.tv/beto (last category: Minecraft)'] },
          { kind: 'chat', user: 'mod', message: '!shoutout beto', replies: ['📣 Shoutout to beto'] },
          { kind: 'chat', user: 'viewer', message: '!so @Beto', replies: ['You are not allowed to do that'] },
        ],
        notes: [
          '`!so` is a message of your bot: it asks Twitch for the channel\'s name and its last category, and writes the link.',
          '`!shoutout` uses Twitch\'s own shoutout, the one that shows the card to follow the channel. It works only while you are live, every 2 minutes at most.',
          'With `MOD` only moderators use them (and you, who always can). `@Beto` and `beto` both work.',
          'If you only want the link, without asking Twitch, this response is enough: `📣 Go follow @{username=({channel})}: twitch.tv/{username=({channel})} 💜`.',
        ],
      },
    },
  },
  {
    id: 'lurk',
    group: 'basics',
    topics: ['commands', 'functions'],
    content: {
      es: {
        title: 'Comando !lurk: avisar que miras en silencio',
        summary: 'Quien se queda mirando sin escribir lo avisa con !lurk, y con !volvi cuenta que está de vuelta.',
        steps: [
          ...presetSteps('es', ['lurk']),
          { kind: 'command', aliases: ['volvi', 'unlurk'], response: '👋 ¡{USER.displayName} volvió al chat!', description: 'Avisa que volviste' },
        ],
        conversation: [
          { kind: 'chat', user: 'viewer', message: '!lurk', replies: [{ shown: '👻 Ana se queda mirando en silencio. ¡Gracias por estar!', pattern: '^(👻 Ana se queda mirando en silencio\\. ¡Gracias por estar!|🍿 Ana deja el stream de fondo y se va por palomitas|🥷 Ana desaparece entre las sombras del chat)$' }] },
          { kind: 'chat', user: 'viewer', message: '!volvi', replies: ['👋 ¡Ana volvió al chat!'] },
        ],
        notes: [
          'Hacer lurk es mirar un stream sin escribir en el chat. El comando deja que esa persona salude sin tener que conversar.',
          '[`{random=(...)}`](/docs/functions#random) elige una de las frases. Van separadas por comas, así que no pongas comas dentro de una frase.',
          'Para sumar una frase tuya, agrega una coma y el texto antes del último `)`.',
          'Si el chat es grande, ponle un **cooldown** al comando para que no se repita muy seguido.',
        ],
      },
      en: {
        title: '!lurk command: tell chat you are lurking',
        summary: 'Viewers who stay without chatting say so with !lurk, and tell chat they are back with !unlurk.',
        steps: [
          ...presetSteps('en', ['lurk']),
          { kind: 'command', aliases: ['unlurk', 'back'], response: '👋 {USER.displayName} is back in chat!', description: 'Says you are back' },
        ],
        conversation: [
          { kind: 'chat', user: 'viewer', message: '!lurk', replies: [{ shown: '👻 Ana is lurking. Thanks for being here!', pattern: '^(👻 Ana is lurking\\. Thanks for being here!|🍿 Ana keeps the stream on and goes for popcorn|🥷 Ana vanishes into the shadows of the chat)$' }] },
          { kind: 'chat', user: 'viewer', message: '!unlurk', replies: ['👋 Ana is back in chat!'] },
        ],
        notes: [
          'To lurk is to watch a stream without typing in chat. The command lets those viewers say hi without having to talk.',
          '[`{random=(...)}`](/docs/functions#random) picks one of the lines. Commas separate them, so do not use a comma inside a line.',
          'To add a line of your own, write a comma and the text before the last `)`.',
          'In a busy chat, give the command a **cooldown** so it does not repeat too often.',
        ],
      },
    },
  },
  {
    id: 'death-counter',
    group: 'basics',
    topics: ['commands', 'variables'],
    content: {
      es: {
        title: 'Contador de muertes',
        summary: 'Un número que los moderadores suben y cualquiera puede ver.',
        steps: [
          { kind: 'command', aliases: ['muerte'], roles: ['MOD'], response: '💀 Muertes: {COUNTER}', description: 'Suma una muerte' },
          { kind: 'command', aliases: ['muertes'], response: '💀 {BROADCASTER} lleva {COUNTER.muerte} muertes', description: 'Muestra el contador' },
        ],
        conversation: [
          { kind: 'chat', user: 'mod', message: '!muerte', replies: ['💀 Muertes: 1'] },
          { kind: 'chat', user: 'mod', message: '!muerte', replies: ['💀 Muertes: 2'] },
          { kind: 'chat', user: 'viewer', message: '!muertes', replies: ['💀 streamer lleva 2 muertes'] },
        ],
        notes: [
          '`{COUNTER}` suma uno en cada uso; `{COUNTER.muerte}` solo lo muestra.',
          'El número se cambia en `!muerte`, en el panel.',
        ],
      },
      en: {
        title: 'Death counter',
        summary: 'A number that moderators increase and anyone can see.',
        steps: [
          { kind: 'command', aliases: ['death'], roles: ['MOD'], response: '💀 Deaths: {COUNTER}', description: 'Adds a death' },
          { kind: 'command', aliases: ['deaths'], response: '💀 {BROADCASTER} has died {COUNTER.death} times', description: 'Shows the counter' },
        ],
        conversation: [
          { kind: 'chat', user: 'mod', message: '!death', replies: ['💀 Deaths: 1'] },
          { kind: 'chat', user: 'mod', message: '!death', replies: ['💀 Deaths: 2'] },
          { kind: 'chat', user: 'viewer', message: '!deaths', replies: ['💀 streamer has died 2 times'] },
        ],
        notes: [
          '`{COUNTER}` adds one per use; `{COUNTER.death}` only shows it.',
          'Change the number on `!death` in the panel.',
        ],
      },
    },
  },
  {
    id: 'viewer-queue',
    group: 'lists',
    topics: ['lists', 'subcommands', 'functions'],
    content: {
      es: {
        title: 'Cola de espectadores',
        summary: 'Para jugar con el chat: se anotan, ven la cola, y los moderadores llaman al siguiente o la cierran.',
        steps: [
          { kind: 'list', name: 'cola' },
          {
            kind: 'command',
            aliases: ['sumarme'],
            response: '{if=({addlistitem=(cola, {"key":"{USER.username}","value":"{USER.displayName}"})} == true / ✅ {USER.displayName} se sumó a la cola / {USER.displayName}, ya estás en la cola o está cerrada)}',
            description: 'Te anota en la cola',
          },
          {
            kind: 'command',
            aliases: ['salir'],
            response: '{if=({removelistitem=(cola, {USER.username})} == true / {USER.displayName} salió de la cola / {USER.displayName}, no estabas en la cola)}',
            description: 'Te saca de la cola',
          },
          { kind: 'command', aliases: ['cola'], response: '📋 Cola: {separator=({LIST.cola.value}, ", ")}', description: 'Muestra la cola' },
          {
            kind: 'command',
            aliases: ['siguiente'],
            roles: ['MOD'],
            response: '🎮 Le toca a @{LIST.cola.key.0}{silent=({removelistitem=(cola, {LIST.cola.key.0})})}',
            description: 'Llama al primero de la cola',
          },
          { kind: 'command', aliases: ['cerrarcola'], roles: ['MOD'], response: '{silent=({listoff=(cola)})}🔒 La cola está cerrada', description: 'Cierra la cola' },
          { kind: 'command', aliases: ['abrircola'], roles: ['MOD'], response: '{silent=({liston=(cola)})}🔓 La cola está abierta: usa !sumarme', description: 'Abre la cola' },
        ],
        conversation: [
          { kind: 'chat', user: 'viewer', message: '!sumarme', replies: ['✅ Ana se sumó a la cola'] },
          { kind: 'chat', user: 'viewer2', message: '!sumarme', replies: ['✅ Beto se sumó a la cola'] },
          { kind: 'chat', user: 'viewer', message: '!sumarme', replies: ['Ana, ya estás en la cola o está cerrada'] },
          { kind: 'chat', user: 'subscriber', message: '!cola', replies: ['📋 Cola: Ana, Beto'] },
          { kind: 'chat', user: 'mod', message: '!siguiente', replies: ['🎮 Le toca a @ana'] },
          { kind: 'chat', user: 'mod', message: '!cerrarcola', replies: ['🔒 La cola está cerrada'] },
          { kind: 'chat', user: 'subscriber', message: '!sumarme', replies: ['Carla, ya estás en la cola o está cerrada'] },
          { kind: 'chat', user: 'viewer2', message: '!cola', replies: ['📋 Cola: Beto'] },
        ],
        notes: [
          'Cada elemento de la cola usa el usuario como clave (`key`), así nadie se anota dos veces, y el nombre visible como `value`.',
          'Las funciones de listas responden `true` o `false`: `{if=(... == true / ... / ...)}` elige el mensaje.',
          'Un comando para todos puede usar `addlistitem` porque las funciones de listas tienen el permiso de quien armó el comando, no de quien lo escribe.',
          '`{LIST.cola.key.0}` es la clave del primer elemento (se cuenta desde 0).',
          'Con la lista cerrada (`listoff`) no se puede sumar nadie, pero se puede seguir sacando gente.',
        ],
      },
      en: {
        title: 'Viewer queue',
        summary: 'To play with chat: viewers join, see the queue, and moderators call the next one or close it.',
        steps: [
          { kind: 'list', name: 'queue' },
          {
            kind: 'command',
            aliases: ['join'],
            response: '{if=({addlistitem=(queue, {"key":"{USER.username}","value":"{USER.displayName}"})} == true / ✅ {USER.displayName} joined the queue / {USER.displayName}, you are already in the queue or it is closed)}',
            description: 'Adds you to the queue',
          },
          {
            kind: 'command',
            aliases: ['leave'],
            response: '{if=({removelistitem=(queue, {USER.username})} == true / {USER.displayName} left the queue / {USER.displayName}, you were not in the queue)}',
            description: 'Takes you out of the queue',
          },
          { kind: 'command', aliases: ['queue'], response: '📋 Queue: {separator=({LIST.queue.value}, ", ")}', description: 'Shows the queue' },
          {
            kind: 'command',
            aliases: ['next'],
            roles: ['MOD'],
            response: '🎮 Your turn, @{LIST.queue.key.0}{silent=({removelistitem=(queue, {LIST.queue.key.0})})}',
            description: 'Calls the first one in the queue',
          },
          { kind: 'command', aliases: ['closequeue'], roles: ['MOD'], response: '{silent=({listoff=(queue)})}🔒 The queue is closed', description: 'Closes the queue' },
          { kind: 'command', aliases: ['openqueue'], roles: ['MOD'], response: '{silent=({liston=(queue)})}🔓 The queue is open: type !join', description: 'Opens the queue' },
        ],
        conversation: [
          { kind: 'chat', user: 'viewer', message: '!join', replies: ['✅ Ana joined the queue'] },
          { kind: 'chat', user: 'viewer2', message: '!join', replies: ['✅ Beto joined the queue'] },
          { kind: 'chat', user: 'viewer', message: '!join', replies: ['Ana, you are already in the queue or it is closed'] },
          { kind: 'chat', user: 'subscriber', message: '!queue', replies: ['📋 Queue: Ana, Beto'] },
          { kind: 'chat', user: 'mod', message: '!next', replies: ['🎮 Your turn, @ana'] },
          { kind: 'chat', user: 'mod', message: '!closequeue', replies: ['🔒 The queue is closed'] },
          { kind: 'chat', user: 'subscriber', message: '!join', replies: ['Carla, you are already in the queue or it is closed'] },
          { kind: 'chat', user: 'viewer2', message: '!queue', replies: ['📋 Queue: Beto'] },
        ],
        notes: [
          'Each item of the queue uses the username as its `key`, so nobody joins twice, and the display name as its `value`.',
          'List functions answer `true` or `false`: `{if=(... == true / ... / ...)}` picks the message.',
          'A command for everyone can use `addlistitem` because list functions have the permission of whoever set the command up, not of whoever types it.',
          '`{LIST.queue.key.0}` is the key of the first item (counting from 0).',
          'While the list is closed (`listoff`) nobody can join, but people can still be taken out.',
        ],
      },
    },
  },
  {
    id: 'tournament',
    group: 'lists',
    topics: ['lists', 'functions'],
    content: {
      es: {
        title: 'Ranking de un torneo',
        summary: 'Puntos por jugador en una lista, un comando para sumar y un top ordenado.',
        steps: [
          {
            kind: 'list',
            name: 'torneo',
            items: [
              { key: 'ana', value: 'Ana', puntos: 3 },
              { key: 'beto', value: 'Beto', puntos: 5 },
              { key: 'carla', value: 'Carla', puntos: 1 },
            ],
          },
          { kind: 'command', aliases: ['top'], response: '🏆 {sortlist=({LIST.torneo.value}, {LIST.torneo.puntos}, " | ", desc, number, numbered)}', description: 'Muestra el ranking' },
          { kind: 'command', aliases: ['punto'], roles: ['MOD'], response: '{if=({LIST.torneo.find({username=({jugador})}).key} == "" / {jugador} no está en el torneo / {command=(!sumarpunto {username=({jugador})})})}', description: 'Suma un punto a un jugador' },
          {
            kind: 'command',
            aliases: ['sumarpunto'],
            subcommand: true,
            response: '{silent=({updatelistitem=(torneo, {clave}, {"puntos":{command=(!puntajemas1 {clave})}})})}✅ +1 para {LIST.torneo.find({clave}).value}: ahora tiene {LIST.torneo.find({clave}).puntos}',
            description: 'Suma un punto al jugador con esa clave',
          },
          { kind: 'command', aliases: ['puntajemas1'], subcommand: true, response: '{math=({LIST.torneo.find({clave}).puntos} + 1)}', description: 'El puntaje del jugador más uno' },
        ],
        conversation: [
          { kind: 'chat', user: 'viewer', message: '!top', replies: ['🏆 1. Beto | 2. Ana | 3. Carla'] },
          { kind: 'chat', user: 'mod', message: '!punto @Carla', replies: ['✅ +1 para Carla: ahora tiene 2'] },
          { kind: 'chat', user: 'mod', message: '!punto @Carla', replies: ['✅ +1 para Carla: ahora tiene 3'] },
          { kind: 'chat', user: 'mod', message: '!punto @Carla', replies: ['✅ +1 para Carla: ahora tiene 4'] },
          { kind: 'chat', user: 'viewer', message: '!top', replies: ['🏆 1. Beto | 2. Carla | 3. Ana'] },
          { kind: 'chat', user: 'mod', message: '!punto pepe', replies: ['pepe no está en el torneo'] },
        ],
        notes: [
          'Además de `key` y `value`, cada jugador tiene un campo propio: `puntos`. Los elementos se cargan desde la página de la lista en el panel.',
          '`{LIST.torneo.value}` son todos los nombres y `{LIST.torneo.puntos}` todos los puntos, en el mismo orden; `sortlist` ordena los nombres por los puntos, de mayor a menor (`desc`), como números (`number`) y numerados (`numbered`).',
          '`!punto` revisa que el jugador exista (`find` de una clave que no está da un texto vacío) y le pasa el nombre normalizado (`@Carla` → `carla`) al subcomando `!sumarpunto`, que usa otro, `!puntajemas1`, para calcular el puntaje nuevo. Separarlo no es solo prolijidad: cada comando tiene un límite de anidamiento y de operaciones, y cada subcomando empieza su propia cuenta.',
        ],
      },
      en: {
        title: 'Tournament ranking',
        summary: 'Points per player in a list, a command to add points, and a sorted top.',
        steps: [
          {
            kind: 'list',
            name: 'tournament',
            items: [
              { key: 'ana', value: 'Ana', points: 3 },
              { key: 'beto', value: 'Beto', points: 5 },
              { key: 'carla', value: 'Carla', points: 1 },
            ],
          },
          { kind: 'command', aliases: ['top'], response: '🏆 {sortlist=({LIST.tournament.value}, {LIST.tournament.points}, " | ", desc, number, numbered)}', description: 'Shows the ranking' },
          { kind: 'command', aliases: ['point'], roles: ['MOD'], response: '{if=({LIST.tournament.find({username=({player})}).key} == "" / {player} is not in the tournament / {command=(!addpoint {username=({player})})})}', description: 'Gives a player one point' },
          {
            kind: 'command',
            aliases: ['addpoint'],
            subcommand: true,
            response: '{silent=({updatelistitem=(tournament, {key}, {"points":{command=(!scoreplus1 {key})}})})}✅ +1 for {LIST.tournament.find({key}).value}: now at {LIST.tournament.find({key}).points}',
            description: 'Gives one point to the player with that key',
          },
          { kind: 'command', aliases: ['scoreplus1'], subcommand: true, response: '{math=({LIST.tournament.find({key}).points} + 1)}', description: 'The score of the player plus one' },
        ],
        conversation: [
          { kind: 'chat', user: 'viewer', message: '!top', replies: ['🏆 1. Beto | 2. Ana | 3. Carla'] },
          { kind: 'chat', user: 'mod', message: '!point @Carla', replies: ['✅ +1 for Carla: now at 2'] },
          { kind: 'chat', user: 'mod', message: '!point @Carla', replies: ['✅ +1 for Carla: now at 3'] },
          { kind: 'chat', user: 'mod', message: '!point @Carla', replies: ['✅ +1 for Carla: now at 4'] },
          { kind: 'chat', user: 'viewer', message: '!top', replies: ['🏆 1. Beto | 2. Carla | 3. Ana'] },
          { kind: 'chat', user: 'mod', message: '!point pepe', replies: ['pepe is not in the tournament'] },
        ],
        notes: [
          'Besides `key` and `value`, each player has a field of its own: `points`. Items are added from the list\'s page in the panel.',
          '`{LIST.tournament.value}` holds every name and `{LIST.tournament.points}` every score, in the same order; `sortlist` sorts the names by the points, highest first (`desc`), as numbers (`number`), and numbered (`numbered`).',
          '`!point` checks that the player exists (`find` of a key that is not there gives an empty text) and passes the normalized name (`@Carla` → `carla`) to the `!addpoint` subcommand, which uses another one, `!scoreplus1`, to work out the new score. Splitting it is not only tidier: each command has a limit of nesting and operations, and each subcommand starts its own count.',
        ],
      },
    },
  },
  {
    id: 'game-suggestions',
    group: 'lists',
    topics: ['lists', 'functions'],
    content: {
      es: {
        title: 'Sugerencias de juegos',
        summary: 'Cada persona sugiere un juego (y lo puede cambiar), todos ven la lista y los moderadores la limpian.',
        steps: [
          { kind: 'list', name: 'sugerencias' },
          {
            kind: 'command',
            aliases: ['sugerir'],
            response: '{if=({updatelistitem=(sugerencias, {USER.username}, {VALUE})} == true / 🔁 {USER.displayName} cambió su sugerencia por {VALUE} / {silent=({addlistitem=(sugerencias, {"key":"{USER.username}","value":"{VALUE}"})})}💡 {USER.displayName} sugirió {VALUE})}',
            description: 'Sugiere un juego (uno por persona)',
          },
          { kind: 'command', aliases: ['sugerencias'], response: '{if=({LIST.sugerencias.key.0} == "" / 🎮 Todavía no hay sugerencias / 🎮 Sugerencias: {separator=({LIST.sugerencias.value}, " | ")})}', description: 'Muestra las sugerencias' },
          {
            kind: 'command',
            aliases: ['borrarsugerencia'],
            roles: ['MOD'],
            response: '{if=({removelistitem=(sugerencias, {username=({persona})})} == true / 🗑️ Borré la sugerencia de {persona} / {persona} no tenía sugerencias)}',
            description: 'Borra la sugerencia de alguien',
          },
          { kind: 'command', aliases: ['limpiarsugerencias'], roles: ['MOD'], response: '{silent=({cleanlist=(sugerencias)})}🧹 Listo, borré todas las sugerencias', description: 'Borra todas las sugerencias' },
        ],
        conversation: [
          { kind: 'chat', user: 'viewer', message: '!sugerir Half-Life 2 / Episode One', replies: ['💡 Ana sugirió Half-Life 2 / Episode One'] },
          { kind: 'chat', user: 'viewer2', message: '!sugerir Celeste', replies: ['💡 Beto sugirió Celeste'] },
          { kind: 'chat', user: 'viewer', message: '!sugerir Hades', replies: ['🔁 Ana cambió su sugerencia por Hades'] },
          { kind: 'chat', user: 'subscriber', message: '!sugerencias', replies: ['🎮 Sugerencias: Hades | Celeste'] },
          { kind: 'chat', user: 'mod', message: '!borrarsugerencia @Beto', replies: ['🗑️ Borré la sugerencia de @Beto'] },
          { kind: 'chat', user: 'mod', message: '!borrarsugerencia @Beto', replies: ['@Beto no tenía sugerencias'] },
          { kind: 'chat', user: 'mod', message: '!limpiarsugerencias', replies: ['🧹 Listo, borré todas las sugerencias'] },
          { kind: 'chat', user: 'viewer', message: '!sugerencias', replies: ['🎮 Todavía no hay sugerencias'] },
        ],
        notes: [
          'La clave de cada sugerencia es el usuario, así cada persona tiene una sola; el valor es el juego.',
          '`{updatelistitem=(sugerencias, {USER.username}, {VALUE})}` le pone el juego nuevo a quien ya había sugerido y responde `true`. Si responde `false` (no tenía sugerencia), `addlistitem` la agrega.',
          '`{VALUE}` es todo lo que se escribió después del comando, y las funciones de listas lo reciben entero aunque tenga `/` o comas.',
          '`{LIST.sugerencias.key.0}` queda vacío cuando la lista no tiene elementos.',
          '`username` pasa `@Beto` a `beto`, la clave con la que se guardó.',
        ],
      },
      en: {
        title: 'Game suggestions',
        summary: 'Each person suggests a game (and can change it), everyone sees the list, and moderators clear it.',
        steps: [
          { kind: 'list', name: 'suggestions' },
          {
            kind: 'command',
            aliases: ['suggest'],
            response: '{if=({updatelistitem=(suggestions, {USER.username}, {VALUE})} == true / 🔁 {USER.displayName} changed their suggestion to {VALUE} / {silent=({addlistitem=(suggestions, {"key":"{USER.username}","value":"{VALUE}"})})}💡 {USER.displayName} suggested {VALUE})}',
            description: 'Suggests a game (one per person)',
          },
          { kind: 'command', aliases: ['suggestions'], response: '{if=({LIST.suggestions.key.0} == "" / 🎮 No suggestions yet / 🎮 Suggestions: {separator=({LIST.suggestions.value}, " | ")})}', description: 'Shows the suggestions' },
          {
            kind: 'command',
            aliases: ['removesuggestion'],
            roles: ['MOD'],
            response: '{if=({removelistitem=(suggestions, {username=({person})})} == true / 🗑️ Removed the suggestion of {person} / {person} had no suggestion)}',
            description: 'Removes someone\'s suggestion',
          },
          { kind: 'command', aliases: ['clearsuggestions'], roles: ['MOD'], response: '{silent=({cleanlist=(suggestions)})}🧹 Done, every suggestion is gone', description: 'Removes every suggestion' },
        ],
        conversation: [
          { kind: 'chat', user: 'viewer', message: '!suggest Half-Life 2 / Episode One', replies: ['💡 Ana suggested Half-Life 2 / Episode One'] },
          { kind: 'chat', user: 'viewer2', message: '!suggest Celeste', replies: ['💡 Beto suggested Celeste'] },
          { kind: 'chat', user: 'viewer', message: '!suggest Hades', replies: ['🔁 Ana changed their suggestion to Hades'] },
          { kind: 'chat', user: 'subscriber', message: '!suggestions', replies: ['🎮 Suggestions: Hades | Celeste'] },
          { kind: 'chat', user: 'mod', message: '!removesuggestion @Beto', replies: ['🗑️ Removed the suggestion of @Beto'] },
          { kind: 'chat', user: 'mod', message: '!removesuggestion @Beto', replies: ['@Beto had no suggestion'] },
          { kind: 'chat', user: 'mod', message: '!clearsuggestions', replies: ['🧹 Done, every suggestion is gone'] },
          { kind: 'chat', user: 'viewer', message: '!suggestions', replies: ['🎮 No suggestions yet'] },
        ],
        notes: [
          'The key of each suggestion is the username, so each person has only one; the value is the game.',
          '`{updatelistitem=(suggestions, {USER.username}, {VALUE})}` sets the new game for whoever already suggested one and answers `true`. When it answers `false` (no suggestion yet), `addlistitem` adds it.',
          '`{VALUE}` is everything typed after the command, and the list functions get it whole, even with `/` or commas.',
          '`{LIST.suggestions.key.0}` is empty while the list has no items.',
          '`username` turns `@Beto` into `beto`, the key it was stored with.',
        ],
      },
    },
  },
  {
    id: 'quotes',
    group: 'lists',
    topics: ['lists', 'functions'],
    content: {
      es: {
        title: 'Frases del canal',
        summary: 'Los moderadores guardan las frases memorables del stream y cualquiera las puede ver.',
        steps: [
          { kind: 'list', name: 'frases' },
          { kind: 'command', aliases: ['agregarfrase'], roles: ['MOD'], response: '{if=({addlistitem=(frases, {VALUE})} == true / 💬 Guardada: {VALUE} / Esa frase ya estaba)}', description: 'Guarda una frase' },
          { kind: 'command', aliases: ['frases'], response: '{if=({LIST.frases.key.0} == "" / 💬 Todavía no hay frases / 💬 {separator=({LIST.frases.value}, " · ")})}', description: 'Muestra las frases' },
          { kind: 'command', aliases: ['borrarfrase'], roles: ['MOD'], response: '{if=({removelistitem=(frases, {VALUE})} == true / 🗑️ Frase borrada / No encontré esa frase)}', description: 'Borra una frase' },
        ],
        conversation: [
          { kind: 'chat', user: 'mod', message: '!agregarfrase Hola, chat: hoy se gana o se aprende', replies: ['💬 Guardada: Hola, chat: hoy se gana o se aprende'] },
          { kind: 'chat', user: 'mod', message: '!agregarfrase Esto es 50/50', replies: ['💬 Guardada: Esto es 50/50'] },
          { kind: 'chat', user: 'mod', message: '!agregarfrase Esto es 50/50', replies: ['Esa frase ya estaba'] },
          { kind: 'chat', user: 'viewer', message: '!frases', replies: ['💬 Hola, chat: hoy se gana o se aprende · Esto es 50/50'] },
          { kind: 'chat', user: 'mod', message: '!borrarfrase Esto es 50/50', replies: ['🗑️ Frase borrada'] },
          { kind: 'chat', user: 'viewer', message: '!frases', replies: ['💬 Hola, chat: hoy se gana o se aprende'] },
        ],
        notes: [
          'Con un solo texto, `addlistitem` lo guarda como clave y como valor: la frase misma es la clave, así no se guarda dos veces.',
          'Para borrar una frase se escribe igual que cuando se guardó.',
          '`{VALUE}` llega entero a la función, con sus comas y sus `/`.',
        ],
      },
      en: {
        title: 'Channel quotes',
        summary: 'Moderators save the stream\'s memorable lines and anyone can see them.',
        steps: [
          { kind: 'list', name: 'quotes' },
          { kind: 'command', aliases: ['addquote'], roles: ['MOD'], response: '{if=({addlistitem=(quotes, {VALUE})} == true / 💬 Saved: {VALUE} / That quote was already there)}', description: 'Saves a quote' },
          { kind: 'command', aliases: ['quotes'], response: '{if=({LIST.quotes.key.0} == "" / 💬 No quotes yet / 💬 {separator=({LIST.quotes.value}, " · ")})}', description: 'Shows the quotes' },
          { kind: 'command', aliases: ['removequote'], roles: ['MOD'], response: '{if=({removelistitem=(quotes, {VALUE})} == true / 🗑️ Quote removed / I could not find that quote)}', description: 'Removes a quote' },
        ],
        conversation: [
          { kind: 'chat', user: 'mod', message: '!addquote Hi, chat: today we win or we learn', replies: ['💬 Saved: Hi, chat: today we win or we learn'] },
          { kind: 'chat', user: 'mod', message: '!addquote This is 50/50', replies: ['💬 Saved: This is 50/50'] },
          { kind: 'chat', user: 'mod', message: '!addquote This is 50/50', replies: ['That quote was already there'] },
          { kind: 'chat', user: 'viewer', message: '!quotes', replies: ['💬 Hi, chat: today we win or we learn · This is 50/50'] },
          { kind: 'chat', user: 'mod', message: '!removequote This is 50/50', replies: ['🗑️ Quote removed'] },
          { kind: 'chat', user: 'viewer', message: '!quotes', replies: ['💬 Hi, chat: today we win or we learn'] },
        ],
        notes: [
          'With a single text, `addlistitem` stores it as both the key and the value: the quote itself is the key, so it is never saved twice.',
          'To remove a quote, type it as it was saved.',
          '`{VALUE}` reaches the function whole, with its commas and its `/`.',
        ],
      },
    },
  },
  {
    id: 'stream-checkin',
    group: 'lists',
    topics: ['lists', 'functions', 'events', 'subcommands'],
    content: {
      es: {
        title: 'Check-in en cada stream',
        summary: 'Una vez por stream, cada uno hace !checkin; el bot cuenta cuántos streams vino cada persona y arma el ranking.',
        steps: [
          { kind: 'list', name: 'checkins' },
          { kind: 'list', name: 'hoy' },
          { kind: 'event', key: 'onstreamonline', action: '{silent=({cleanlist=(hoy)})}☀️ ¡Arrancó el stream! Hagan !checkin para sumar' },
          {
            kind: 'command',
            aliases: ['sumarcheckin'],
            subcommand: true,
            response: '{if=({LIST.checkins.find({USER.username}).key} == "" / {silent=({addlistitem=(checkins, {"key":"{USER.username}","value":"{USER.displayName}","veces":1})})}✅ Primer check-in de {USER.displayName} / {silent=({updatelistitem=(checkins, {USER.username}, {"veces":{command=(!checkinmas1)}})})}✅ {USER.displayName} lleva {LIST.checkins.find({USER.username}).veces} check-ins)}',
            description: 'Suma un check-in a quien lo usa',
          },
          { kind: 'command', aliases: ['checkinmas1'], subcommand: true, response: '{math=({LIST.checkins.find({USER.username}).veces} + 1)}', description: 'Los check-ins de quien lo usa, más uno' },
          { kind: 'command', aliases: ['checkin'], response: '{if=({addlistitem=(hoy, {USER.username})} == true / {command=(!sumarcheckin)} / {USER.displayName}, ya hiciste check-in en este stream)}', description: 'Haz check-in en este stream' },
          { kind: 'command', aliases: ['checkins'], response: '📅 {sortlist=({LIST.checkins.value}, {LIST.checkins.veces}, " | ", desc, number, numbered)}', description: 'Muestra el ranking de check-ins' },
        ],
        conversation: [
          { kind: 'event', type: 'stream.online', data: { broadcaster_user_id: '1001', broadcaster_user_login: 'streamer', broadcaster_user_name: 'Streamer', type: 'live', started_at: '2026-12-07T20:00:00Z' }, replies: ['☀️ ¡Arrancó el stream! Hagan !checkin para sumar'] },
          { kind: 'chat', user: 'viewer', message: '!checkin', replies: ['✅ Primer check-in de Ana'] },
          { kind: 'chat', user: 'viewer', message: '!checkin', replies: ['Ana, ya hiciste check-in en este stream'] },
          { kind: 'chat', user: 'viewer2', message: '!checkin', replies: ['✅ Primer check-in de Beto'] },
          { kind: 'event', type: 'stream.online', data: { broadcaster_user_id: '1001', broadcaster_user_login: 'streamer', broadcaster_user_name: 'Streamer', type: 'live', started_at: '2026-12-08T20:00:00Z' }, replies: ['☀️ ¡Arrancó el stream! Hagan !checkin para sumar'] },
          { kind: 'chat', user: 'viewer', message: '!checkin', replies: ['✅ Ana lleva 2 check-ins'] },
          { kind: 'chat', user: 'subscriber', message: '!checkins', replies: ['📅 1. Ana | 2. Beto'] },
        ],
        notes: [
          'Dos listas: `hoy` anota quién ya hizo check-in en este stream (con un solo texto, su usuario) y `checkins` guarda cuántas veces vino cada uno, en el campo `veces`.',
          'Cuando empieza el stream, el evento `onstreamonline` vacía `hoy` con `cleanlist`.',
          '`addlistitem` responde `false` si la clave ya está: así `!checkin` sabe si ya lo hiciste en este stream.',
          '`!sumarcheckin` agrega a quien viene por primera vez con `veces` en 1, o le suma uno con `updatelistitem`; la cuenta la hace `!checkinmas1` con `math`. Están aparte para que cada comando quede dentro de sus límites.',
        ],
      },
      en: {
        title: 'Check-in every stream',
        summary: 'Once per stream, everyone types !checkin; the bot counts how many streams each person came to and ranks them.',
        steps: [
          { kind: 'list', name: 'checkins' },
          { kind: 'list', name: 'today' },
          { kind: 'event', key: 'onstreamonline', action: '{silent=({cleanlist=(today)})}☀️ The stream is live! Type !checkin to count it' },
          {
            kind: 'command',
            aliases: ['addcheckin'],
            subcommand: true,
            response: '{if=({LIST.checkins.find({USER.username}).key} == "" / {silent=({addlistitem=(checkins, {"key":"{USER.username}","value":"{USER.displayName}","times":1})})}✅ First check-in for {USER.displayName} / {silent=({updatelistitem=(checkins, {USER.username}, {"times":{command=(!checkinplus1)}})})}✅ {USER.displayName} has {LIST.checkins.find({USER.username}).times} check-ins)}',
            description: 'Adds a check-in for whoever uses it',
          },
          { kind: 'command', aliases: ['checkinplus1'], subcommand: true, response: '{math=({LIST.checkins.find({USER.username}).times} + 1)}', description: 'The check-ins of whoever uses it, plus one' },
          { kind: 'command', aliases: ['checkin'], response: '{if=({addlistitem=(today, {USER.username})} == true / {command=(!addcheckin)} / {USER.displayName}, you already checked in this stream)}', description: 'Check in this stream' },
          { kind: 'command', aliases: ['checkins'], response: '📅 {sortlist=({LIST.checkins.value}, {LIST.checkins.times}, " | ", desc, number, numbered)}', description: 'Shows the check-in ranking' },
        ],
        conversation: [
          { kind: 'event', type: 'stream.online', data: { broadcaster_user_id: '1001', broadcaster_user_login: 'streamer', broadcaster_user_name: 'Streamer', type: 'live', started_at: '2026-12-07T20:00:00Z' }, replies: ['☀️ The stream is live! Type !checkin to count it'] },
          { kind: 'chat', user: 'viewer', message: '!checkin', replies: ['✅ First check-in for Ana'] },
          { kind: 'chat', user: 'viewer', message: '!checkin', replies: ['Ana, you already checked in this stream'] },
          { kind: 'chat', user: 'viewer2', message: '!checkin', replies: ['✅ First check-in for Beto'] },
          { kind: 'event', type: 'stream.online', data: { broadcaster_user_id: '1001', broadcaster_user_login: 'streamer', broadcaster_user_name: 'Streamer', type: 'live', started_at: '2026-12-08T20:00:00Z' }, replies: ['☀️ The stream is live! Type !checkin to count it'] },
          { kind: 'chat', user: 'viewer', message: '!checkin', replies: ['✅ Ana has 2 check-ins'] },
          { kind: 'chat', user: 'subscriber', message: '!checkins', replies: ['📅 1. Ana | 2. Beto'] },
        ],
        notes: [
          'Two lists: `today` notes who already checked in this stream (with a single text, their username) and `checkins` keeps how many times each person came, in the `times` field.',
          'When the stream starts, the `onstreamonline` event empties `today` with `cleanlist`.',
          '`addlistitem` answers `false` when the key is already there: that is how `!checkin` knows you already did it this stream.',
          '`!addcheckin` adds whoever comes for the first time with `times` at 1, or adds one with `updatelistitem`; `!checkinplus1` does the math. They are separate so each command stays within its limits.',
        ],
      },
    },
  },
  {
    id: 'thanks',
    group: 'events',
    topics: ['events', 'functions'],
    content: {
      es: {
        title: 'Agradecer follows, subs, regalos, bits y raids',
        summary: 'Un mensaje automático para cada evento de Twitch, con los datos que manda Twitch.',
        steps: [
          { kind: 'event', key: 'onfollow', action: '¡Gracias por el follow, {DATA.user_name}! 💜' },
          { kind: 'event', key: 'onsub', action: '{if=({DATA.is_gift} == true / {silent=(regalada)} / 🎉 ¡{DATA.user_name} se suscribió con tier {math=({DATA.tier} / 1000)}! Bienvenido a la familia)}' },
          { kind: 'event', key: 'ongift', action: '🎁 {if=({DATA.is_anonymous} == true / Alguien anónimo / {DATA.user_name})} regaló {DATA.total} subs. ¡Gracias!' },
          { kind: 'event', key: 'onbits', action: '💎 {DATA.user_name} tiró {DATA.bits} bits: {MESSAGE}' },
          { kind: 'event', key: 'onraid', action: '🚀 ¡Raid de {DATA.from_broadcaster_user_name} con {DATA.viewers} personas! Vayan a seguirlo: twitch.tv/{DATA.from_broadcaster_user_login}' },
        ],
        conversation: [
          { kind: 'event', type: 'channel.follow', data: { user_id: '111', user_login: 'ana', user_name: 'Ana', followed_at: '2026-12-07T20:00:00Z' }, replies: ['¡Gracias por el follow, Ana! 💜'] },
          { kind: 'event', type: 'channel.subscribe', data: { user_id: '222', user_login: 'beto', user_name: 'Beto', tier: '2000', is_gift: false }, replies: ['🎉 ¡Beto se suscribió con tier 2! Bienvenido a la familia'] },
          { kind: 'event', type: 'channel.subscribe', data: { user_id: '555', user_login: 'eli', user_name: 'Eli', tier: '1000', is_gift: true }, replies: [] },
          { kind: 'event', type: 'channel.subscription.gift', data: { user_id: '333', user_login: 'carla', user_name: 'Carla', total: 5, tier: '1000', is_anonymous: false }, replies: ['🎁 Carla regaló 5 subs. ¡Gracias!'] },
          { kind: 'event', type: 'channel.subscription.gift', data: { user_id: null, user_login: null, user_name: null, total: 1, tier: '1000', is_anonymous: true }, replies: ['🎁 Alguien anónimo regaló 1 subs. ¡Gracias!'] },
          { kind: 'event', type: 'channel.cheer', data: { user_id: '111', user_login: 'ana', user_name: 'Ana', bits: 100, message: 'Cheer100 ¡vamos!', is_anonymous: false }, replies: ['💎 Ana tiró 100 bits: Cheer100 ¡vamos!'] },
          { kind: 'event', type: 'channel.raid', data: { from_broadcaster_user_id: '444', from_broadcaster_user_login: 'dani', from_broadcaster_user_name: 'Dani', viewers: 42 }, replies: ['🚀 ¡Raid de Dani con 42 personas! Vayan a seguirlo: twitch.tv/dani'] },
        ],
        notes: [
          'Cada evento tiene sus datos en `{DATA...}`, con los nombres de campos de Twitch: la página [Eventos](/docs/events) lista los de cada uno.',
          'El tier llega como `1000`, `2000` o `3000`: `{math=({DATA.tier} / 1000)}` lo convierte en 1, 2 o 3.',
          'En los regalos anónimos `user_name` viene vacío: el `if` muestra otro texto.',
          'Twitch también manda un `onsub` por cada sub regalada, con `is_gift` en `true`: el `if` no dice nada para esas, así un regalo de 10 subs da un solo mensaje.',
        ],
      },
      en: {
        title: 'Thank follows, subs, gifts, bits, and raids',
        summary: 'An automatic message for each Twitch event, with the data Twitch sends.',
        steps: [
          { kind: 'event', key: 'onfollow', action: 'Thanks for the follow, {DATA.user_name}! 💜' },
          { kind: 'event', key: 'onsub', action: '{if=({DATA.is_gift} == true / {silent=(gifted)} / 🎉 {DATA.user_name} subscribed at tier {math=({DATA.tier} / 1000)}! Welcome to the family)}' },
          { kind: 'event', key: 'ongift', action: '🎁 {if=({DATA.is_anonymous} == true / Someone anonymous / {DATA.user_name})} gifted {DATA.total} subs. Thank you!' },
          { kind: 'event', key: 'onbits', action: '💎 {DATA.user_name} cheered {DATA.bits} bits: {MESSAGE}' },
          { kind: 'event', key: 'onraid', action: '🚀 Raid from {DATA.from_broadcaster_user_name} with {DATA.viewers} people! Go follow them: twitch.tv/{DATA.from_broadcaster_user_login}' },
        ],
        conversation: [
          { kind: 'event', type: 'channel.follow', data: { user_id: '111', user_login: 'ana', user_name: 'Ana', followed_at: '2026-12-07T20:00:00Z' }, replies: ['Thanks for the follow, Ana! 💜'] },
          { kind: 'event', type: 'channel.subscribe', data: { user_id: '222', user_login: 'beto', user_name: 'Beto', tier: '2000', is_gift: false }, replies: ['🎉 Beto subscribed at tier 2! Welcome to the family'] },
          { kind: 'event', type: 'channel.subscribe', data: { user_id: '555', user_login: 'eli', user_name: 'Eli', tier: '1000', is_gift: true }, replies: [] },
          { kind: 'event', type: 'channel.subscription.gift', data: { user_id: '333', user_login: 'carla', user_name: 'Carla', total: 5, tier: '1000', is_anonymous: false }, replies: ['🎁 Carla gifted 5 subs. Thank you!'] },
          { kind: 'event', type: 'channel.subscription.gift', data: { user_id: null, user_login: null, user_name: null, total: 1, tier: '1000', is_anonymous: true }, replies: ['🎁 Someone anonymous gifted 1 subs. Thank you!'] },
          { kind: 'event', type: 'channel.cheer', data: { user_id: '111', user_login: 'ana', user_name: 'Ana', bits: 100, message: 'Cheer100 let\'s go!', is_anonymous: false }, replies: ['💎 Ana cheered 100 bits: Cheer100 let\'s go!'] },
          { kind: 'event', type: 'channel.raid', data: { from_broadcaster_user_id: '444', from_broadcaster_user_login: 'dani', from_broadcaster_user_name: 'Dani', viewers: 42 }, replies: ['🚀 Raid from Dani with 42 people! Go follow them: twitch.tv/dani'] },
        ],
        notes: [
          'Each event has its data in `{DATA...}`, with Twitch\'s field names: the [Events](/docs/events) page lists those of each one.',
          'The tier arrives as `1000`, `2000`, or `3000`: `{math=({DATA.tier} / 1000)}` turns it into 1, 2, or 3.',
          'In anonymous gifts `user_name` is empty: the `if` shows another text.',
          'Twitch also sends an `onsub` for each gifted sub, with `is_gift` set to `true`: the `if` says nothing for those, so a gift of 10 subs gives a single message.',
        ],
      },
    },
  },
  {
    id: 'rewards',
    group: 'events',
    topics: ['events'],
    content: {
      es: {
        title: 'Recompensas de puntos de canal',
        summary: 'Una acción para una recompensa concreta, otra que usa el texto que escribe quien canjea, y una para el resto.',
        steps: [
          { kind: 'event', key: 'Hidrátate', reward: true, action: '💧 {USER.displayName} canjeó "{DATA.reward.title}": ¡todo el chat a tomar agua!' },
          { kind: 'event', key: 'Pregunta al streamer', reward: true, action: '❓ Pregunta de {USER.displayName}: {MESSAGE}' },
          { kind: 'event', key: 'onpowerup', action: '✨ {USER.displayName} canjeó {DATA.reward.title} por {DATA.reward.cost} puntos' },
        ],
        conversation: [
          { kind: 'event', type: 'channel.channel_points_custom_reward_redemption.add', data: { user_id: '111', user_login: 'ana', user_name: 'Ana', user_input: '', reward: { id: 'r1', title: 'Hidrátate', cost: 100 } }, replies: ['💧 Ana canjeó "Hidrátate": ¡todo el chat a tomar agua!'] },
          { kind: 'event', type: 'channel.channel_points_custom_reward_redemption.add', data: { user_id: '222', user_login: 'beto', user_name: 'Beto', user_input: '¿Qué juego sigue?', reward: { id: 'r2', title: 'Pregunta al streamer', cost: 500 } }, replies: ['❓ Pregunta de Beto: ¿Qué juego sigue?'] },
          { kind: 'event', type: 'channel.channel_points_custom_reward_redemption.add', data: { user_id: '333', user_login: 'carla', user_name: 'Carla', user_input: '', reward: { id: 'r3', title: 'Elegir emote', cost: 300 } }, replies: ['✨ Carla canjeó Elegir emote por 300 puntos'] },
        ],
        notes: [
          'La clave de una recompensa es su título exacto en Twitch (no importan mayúsculas). En el panel: Eventos → Nueva recompensa.',
          '`{MESSAGE}` es el texto que escribió quien canjeó, si la recompensa lo pide.',
          '`onpowerup` corre para las recompensas que no tienen una acción propia, como "Elegir emote".',
        ],
      },
      en: {
        title: 'Channel point rewards',
        summary: 'An action for one reward, another one that uses the text the viewer types, and one for the rest.',
        steps: [
          { kind: 'event', key: 'Hydrate', reward: true, action: '💧 {USER.displayName} redeemed "{DATA.reward.title}": everyone, drink some water!' },
          { kind: 'event', key: 'Ask the streamer', reward: true, action: '❓ Question from {USER.displayName}: {MESSAGE}' },
          { kind: 'event', key: 'onpowerup', action: '✨ {USER.displayName} redeemed {DATA.reward.title} for {DATA.reward.cost} points' },
        ],
        conversation: [
          { kind: 'event', type: 'channel.channel_points_custom_reward_redemption.add', data: { user_id: '111', user_login: 'ana', user_name: 'Ana', user_input: '', reward: { id: 'r1', title: 'Hydrate', cost: 100 } }, replies: ['💧 Ana redeemed "Hydrate": everyone, drink some water!'] },
          { kind: 'event', type: 'channel.channel_points_custom_reward_redemption.add', data: { user_id: '222', user_login: 'beto', user_name: 'Beto', user_input: 'What game is next?', reward: { id: 'r2', title: 'Ask the streamer', cost: 500 } }, replies: ['❓ Question from Beto: What game is next?'] },
          { kind: 'event', type: 'channel.channel_points_custom_reward_redemption.add', data: { user_id: '333', user_login: 'carla', user_name: 'Carla', user_input: '', reward: { id: 'r3', title: 'Pick an emote', cost: 300 } }, replies: ['✨ Carla redeemed Pick an emote for 300 points'] },
        ],
        notes: [
          'A reward\'s key is its exact title on Twitch (letter case does not matter). In the panel: Events → New reward.',
          '`{MESSAGE}` is the text the viewer typed, when the reward asks for one.',
          '`onpowerup` runs for the rewards without an action of their own, such as "Pick an emote".',
        ],
      },
    },
  },
  {
    id: 'rotating-tips',
    group: 'events',
    topics: ['timers', 'lists', 'subcommands'],
    online: true,
    content: {
      es: {
        title: 'Mensajes que rotan cada 20 minutos',
        summary: 'Un timer que, mientras estás en vivo, dice uno de varios mensajes guardados en una lista.',
        steps: [
          {
            kind: 'list',
            name: 'tips',
            items: [
              { key: '1', value: '📸 Sígueme en Instagram: @streamer' },
              { key: '2', value: '💜 ¿Te gusta el stream? Deja un follow' },
              { key: '3', value: '🤖 Escribe !commands para ver todo lo que puedes usar' },
            ],
          },
          { kind: 'command', aliases: ['tip'], subcommand: true, response: '{LIST.tips.find({random=(1,3)}).value}', description: 'Un mensaje al azar de la lista tips' },
          { kind: 'timer', name: 'tips', minutes: 20, action: '{command=(!tip)}' },
        ],
        conversation: [
          { kind: 'timer', name: 'tips', replies: [{ shown: '💜 ¿Te gusta el stream? Deja un follow', pattern: '^(📸 Sígueme en Instagram: @streamer|💜 ¿Te gusta el stream\\? Deja un follow|🤖 Escribe !commands para ver todo lo que puedes usar)$' }] },
        ],
        notes: [
          'Los timers corren solo mientras el stream está en vivo.',
          '`!tip` es un **subcomando**: nadie lo puede escribir en el chat, pero el timer lo llama con `{command=(!tip)}`.',
          'Las claves de la lista son `1`, `2` y `3`, así `{random=(1,3)}` elige una. Para sumar un mensaje, agrega el elemento `4` y cambia el `3` por `4`.',
        ],
      },
      en: {
        title: 'Messages that rotate every 20 minutes',
        summary: 'A timer that, while you are live, says one of several messages kept in a list.',
        steps: [
          {
            kind: 'list',
            name: 'tips',
            items: [
              { key: '1', value: '📸 Follow me on Instagram: @streamer' },
              { key: '2', value: '💜 Enjoying the stream? Hit follow' },
              { key: '3', value: '🤖 Type !commands to see everything you can use' },
            ],
          },
          { kind: 'command', aliases: ['tip'], subcommand: true, response: '{LIST.tips.find({random=(1,3)}).value}', description: 'A random message of the tips list' },
          { kind: 'timer', name: 'tips', minutes: 20, action: '{command=(!tip)}' },
        ],
        conversation: [
          { kind: 'timer', name: 'tips', replies: [{ shown: '💜 Enjoying the stream? Hit follow', pattern: '^(📸 Follow me on Instagram: @streamer|💜 Enjoying the stream\\? Hit follow|🤖 Type !commands to see everything you can use)$' }] },
        ],
        notes: [
          'Timers run only while the stream is live.',
          '`!tip` is a **subcommand**: nobody can type it in the chat, but the timer calls it with `{command=(!tip)}`.',
          'The list keys are `1`, `2`, and `3`, so `{random=(1,3)}` picks one. To add a message, add item `4` and change the `3` to `4`.',
        ],
      },
    },
  },
  {
    id: 'hydration',
    group: 'events',
    topics: ['timers', 'lists'],
    online: true,
    content: {
      es: {
        title: 'Recordatorio para tomar agua en el stream',
        summary: 'Tu bot te recuerda tomar agua cada 30 minutos mientras estás en vivo, y el chat ve cuántos vasos llevas.',
        steps: [
          { kind: 'list', name: 'contadores', items: [{ key: 'vasos', value: '0' }] },
          { kind: 'timer', name: 'agua', minutes: 30, action: '💧 ¡{BROADCASTER}, hora de tomar agua! Chat, ustedes también. Vasos de hoy: {LIST.contadores.find(vasos).value}' },
          {
            kind: 'command',
            aliases: ['vaso'],
            roles: ['MOD'],
            response: '{silent=({updatelistitem=(contadores, vasos, {math=({LIST.contadores.find(vasos).value} + 1)})})}🥤 ¡Salud! Vasos de hoy: {LIST.contadores.find(vasos).value}',
            description: 'Suma un vaso de agua',
          },
          {
            kind: 'command',
            aliases: ['reiniciarvasos'],
            roles: ['MOD'],
            response: '{silent=({updatelistitem=(contadores, vasos, 0)})}🥤 Vasos en 0',
            description: 'Pone los vasos en 0',
          },
        ],
        conversation: [
          { kind: 'timer', name: 'agua', replies: ['💧 ¡streamer, hora de tomar agua! Chat, ustedes también. Vasos de hoy: 0'] },
          { kind: 'chat', user: 'mod', message: '!vaso', replies: ['🥤 ¡Salud! Vasos de hoy: 1'] },
          { kind: 'chat', user: 'mod', message: '!reiniciarvasos', replies: ['🥤 Vasos en 0'] },
        ],
        notes: [
          'El [timer](/docs/timers) corre solo mientras estás en vivo. Cambia los 30 minutos por los que quieras.',
          'Si solo quieres el recordatorio, crea nada más que el timer y borra de su texto lo de los vasos.',
          'La lista `contadores` guarda el número. Si ya la tienes por [el contador de muertes](/docs/recipes/death-counter), agrégale el elemento `vasos`.',
          'El número queda guardado entre un stream y otro: usa `!reiniciarvasos` al empezar.',
          'Para que te lo pida tu chat, usa una [recompensa de puntos de canal](/docs/recipes/rewards) llamada "Hidrátate".',
        ],
      },
      en: {
        title: 'Hydration reminder: a bot that tells you to drink water',
        summary: 'Your bot reminds you to drink water every 30 minutes while you are live, and chat sees how many glasses you had.',
        steps: [
          { kind: 'list', name: 'counters', items: [{ key: 'glasses', value: '0' }] },
          { kind: 'timer', name: 'water', minutes: 30, action: '💧 {BROADCASTER}, time to drink some water! You too, chat. Glasses today: {LIST.counters.find(glasses).value}' },
          {
            kind: 'command',
            aliases: ['glass'],
            roles: ['MOD'],
            response: '{silent=({updatelistitem=(counters, glasses, {math=({LIST.counters.find(glasses).value} + 1)})})}🥤 Cheers! Glasses today: {LIST.counters.find(glasses).value}',
            description: 'Adds a glass of water',
          },
          {
            kind: 'command',
            aliases: ['resetglasses'],
            roles: ['MOD'],
            response: '{silent=({updatelistitem=(counters, glasses, 0)})}🥤 Glasses back to 0',
            description: 'Sets the glasses to 0',
          },
        ],
        conversation: [
          { kind: 'timer', name: 'water', replies: ['💧 streamer, time to drink some water! You too, chat. Glasses today: 0'] },
          { kind: 'chat', user: 'mod', message: '!glass', replies: ['🥤 Cheers! Glasses today: 1'] },
          { kind: 'chat', user: 'mod', message: '!resetglasses', replies: ['🥤 Glasses back to 0'] },
        ],
        notes: [
          'The [timer](/docs/timers) runs only while you are live. Change the 30 minutes to whatever suits you.',
          'If you only want the reminder, create just the timer and take the glasses out of its text.',
          'The `counters` list keeps the number. If you already have it for [the death counter](/docs/recipes/death-counter), add the item `glasses` to it.',
          'The number stays from one stream to the next: use `!resetglasses` when you start.',
          'To let your chat ask you to drink, use a [channel point reward](/docs/recipes/rewards) called "Hydrate".',
        ],
      },
    },
  },
  {
    id: 'countdown',
    group: 'basics',
    topics: ['functions'],
    content: {
      es: {
        title: 'Cuenta regresiva',
        summary: 'Un comando que manda mensajes unos segundos después.',
        steps: [
          { kind: 'command', aliases: ['cuenta'], roles: ['MOD'], response: '⏳ Arrancamos en 10 segundos...{delay=(5 / 5...)}{delay=(10 / ¡Ya! 🚀)}', description: 'Cuenta regresiva de 10 segundos' },
        ],
        conversation: [
          { kind: 'chat', user: 'mod', message: '!cuenta', replies: ['⏳ Arrancamos en 10 segundos...'] },
          { kind: 'wait', seconds: 5, replies: ['5...'] },
          { kind: 'wait', seconds: 5, replies: ['¡Ya! 🚀'] },
        ],
        notes: [
          '`{delay=(segundos / texto)}` manda el texto como un mensaje aparte, de 1 a 300 segundos después. En su lugar no muestra nada.',
          'Un comando puede programar hasta 3 mensajes así.',
        ],
      },
      en: {
        title: 'Countdown',
        summary: 'A command that sends messages a few seconds later.',
        steps: [
          { kind: 'command', aliases: ['countdown'], roles: ['MOD'], response: '⏳ Starting in 10 seconds...{delay=(5 / 5...)}{delay=(10 / Go! 🚀)}', description: '10-second countdown' },
        ],
        conversation: [
          { kind: 'chat', user: 'mod', message: '!countdown', replies: ['⏳ Starting in 10 seconds...'] },
          { kind: 'wait', seconds: 5, replies: ['5...'] },
          { kind: 'wait', seconds: 5, replies: ['Go! 🚀'] },
        ],
        notes: [
          '`{delay=(seconds / text)}` sends the text as a separate message, 1 to 300 seconds later. In its place it shows nothing.',
          'A command can schedule up to 3 messages this way.',
        ],
      },
    },
  },
  {
    id: 'joke-api',
    group: 'apis',
    topics: ['requests'],
    api: [
      { method: 'GET', url: 'https://icanhazdadjoke.com/', status: 200, json: { id: 'R7UfaahVfFd', joke: 'My dog used to chase people on a bike a lot. It got so bad I had to take his bike away.', status: 200 } },
    ],
    content: {
      es: {
        title: 'Un chiste de una API pública',
        summary: 'Un comando que pide datos a una API y responde con un campo de la respuesta.',
        steps: [
          {
            kind: 'command',
            aliases: ['chiste'],
            response: '😂 {ENDPOINT_RESPONSE.joke}',
            description: 'Un chiste (en inglés)',
            request: { method: 'GET', url: 'https://icanhazdadjoke.com/', headers: { Accept: 'application/json' }, error: 'No pude traer un chiste ahora (error {ENDPOINT_ERROR.status})' },
          },
        ],
        conversation: [
          { kind: 'chat', user: 'viewer', message: '!chiste', replies: ['😂 My dog used to chase people on a bike a lot. It got so bad I had to take his bike away.'] },
        ],
        notes: [
          'Primero corre el request: `GET https://icanhazdadjoke.com/` con el header `Accept: application/json`, que le pide la respuesta en JSON.',
          'La API responde `{"id": "...", "joke": "...", "status": 200}`; la respuesta del comando lee `{ENDPOINT_RESPONSE.joke}`.',
          'Si la API falla, el bot dice el mensaje de error, con el código HTTP en `{ENDPOINT_ERROR.status}`.',
        ],
      },
      en: {
        title: 'A joke from a public API',
        summary: 'A command that asks an API for data and answers with a field of its response.',
        steps: [
          {
            kind: 'command',
            aliases: ['joke'],
            response: '😂 {ENDPOINT_RESPONSE.joke}',
            description: 'A dad joke',
            request: { method: 'GET', url: 'https://icanhazdadjoke.com/', headers: { Accept: 'application/json' }, error: 'Could not get a joke right now (error {ENDPOINT_ERROR.status})' },
          },
        ],
        conversation: [
          { kind: 'chat', user: 'viewer', message: '!joke', replies: ['😂 My dog used to chase people on a bike a lot. It got so bad I had to take his bike away.'] },
        ],
        notes: [
          'The request runs first: `GET https://icanhazdadjoke.com/` with the header `Accept: application/json`, which asks for a JSON answer.',
          'The API answers `{"id": "...", "joke": "...", "status": 200}`; the command\'s response reads `{ENDPOINT_RESPONSE.joke}`.',
          'If the API fails, the bot says the error message, with the HTTP status in `{ENDPOINT_ERROR.status}`.',
        ],
      },
    },
  },
  {
    id: 'quote-api-key',
    group: 'apis',
    topics: ['requests', 'variables'],
    api: [
      { method: 'GET', url: 'https://api.api-ninjas.com/v2/randomquotes', status: 200, json: [{ quote: 'The best way out is always through.', author: 'Robert Frost', work: '', categories: ['inspirational'] }] },
    ],
    content: {
      es: {
        title: 'Una API con clave propia',
        summary: 'Guardar la clave de una API como variable del canal y usarla en un header.',
        steps: [
          { kind: 'variable', name: 'API_NINJAS_KEY', value: 'tu-clave-de-api-ninjas' },
          {
            kind: 'command',
            aliases: ['frase'],
            response: '💬 "{ENDPOINT_RESPONSE.0.quote}" — {ENDPOINT_RESPONSE.0.author}',
            description: 'Una frase célebre (en inglés)',
            request: { method: 'GET', url: 'https://api.api-ninjas.com/v2/randomquotes', headers: { 'X-Api-Key': '{API_NINJAS_KEY}' }, error: 'No pude traer una frase (error {ENDPOINT_ERROR.status})' },
          },
        ],
        conversation: [
          { kind: 'chat', user: 'viewer', message: '!frase', replies: ['💬 "The best way out is always through." — Robert Frost'] },
        ],
        notes: [
          'La clave se guarda en **Configuración → Variables privadas** del panel (solo el broadcaster), cifrada; después no se vuelve a mostrar.',
          'Cualquier `{NOMBRE}` en mayúsculas que no sea del bot es una variable tuya. Por seguridad solo puede ir en los **headers**, nunca en la URL, el body ni la respuesta.',
          'La API responde una lista: `{ENDPOINT_RESPONSE.0.quote}` es el campo `quote` del primer elemento.',
        ],
      },
      en: {
        title: 'An API with your own key',
        summary: 'Keep an API key as a variable of the channel and use it in a header.',
        steps: [
          { kind: 'variable', name: 'API_NINJAS_KEY', value: 'your-api-ninjas-key' },
          {
            kind: 'command',
            aliases: ['quote'],
            response: '💬 "{ENDPOINT_RESPONSE.0.quote}" — {ENDPOINT_RESPONSE.0.author}',
            description: 'A famous quote',
            request: { method: 'GET', url: 'https://api.api-ninjas.com/v2/randomquotes', headers: { 'X-Api-Key': '{API_NINJAS_KEY}' }, error: 'Could not get a quote (error {ENDPOINT_ERROR.status})' },
          },
        ],
        conversation: [
          { kind: 'chat', user: 'viewer', message: '!quote', replies: ['💬 "The best way out is always through." — Robert Frost'] },
        ],
        notes: [
          'The key goes in the panel\'s **Settings → Private variables** (broadcaster only), encrypted; it is never shown again.',
          'Any uppercase `{NAME}` that is not the bot\'s is a variable of yours. For safety it can only go in the **headers**, never in the URL, the body, or the response.',
          'The API answers a list: `{ENDPOINT_RESPONSE.0.quote}` is the `quote` field of the first item.',
        ],
      },
    },
  },
  {
    id: 'followage',
    group: 'apis',
    topics: ['commands', 'requests'],
    presets: ['followage', 'followage-of'],
    api: [
      { method: 'GET', url: 'https://api.twitch.tv/helix/users', status: 200, json: { data: [{ id: '9001', login: 'beto', display_name: 'Beto' }] } },
      { method: 'GET', url: 'https://api.twitch.tv/helix/channels/followers', status: 200, json: { total: 128, data: [{ user_id: '9001', user_name: 'Beto', followed_at: '2024-08-14T21:05:00Z' }] } },
    ],
    content: {
      es: {
        title: 'Comando !followage: hace cuánto te siguen',
        summary: 'Cada persona ve hace cuánto sigue tu canal con !followage, y consulta a otra con !followagede.',
        steps: presetSteps('es', ['followage', 'followage-of']),
        conversation: [
          {
            kind: 'chat', user: 'viewer', message: '!followage',
            replies: [{ shown: '💜 ¡@ana sigue a @streamer desde hace 2 años, 4 meses, 11 días, 1 hora, 20 minutos y 8 segundos! Gracias por ser parte de la comunidad.', pattern: '^💜 ¡@ana sigue a @streamer desde hace \\d+ años?.* y \\d+ [a-zí]+! Gracias por ser parte de la comunidad\\.$' }],
          },
          { kind: 'chat', user: 'broadcaster', message: '!followage', replies: ['¡Eres quien creó el canal, no puedes seguirte a ti mismo! 😄'] },
          {
            kind: 'chat', user: 'viewer', message: '!followagede beto',
            replies: [{ shown: '💜 beto sigue el canal desde hace 2 años, 4 meses, 11 días, 1 hora, 21 minutos y 3 segundos', pattern: '^💜 beto sigue el canal desde hace \\d+ años?.* y \\d+ [a-zí]+$' }],
          },
        ],
        notes: [
          'Le pregunta a Twitch desde cuándo sigue el canal esa persona, con [Get Channel Followers](https://dev.twitch.tv/docs/api/reference/#get-channel-followers) y tu token, que ya tiene el permiso.',
          '[`compareDate`](/docs/functions#compareDate) escribe el tiempo que pasó hasta ahora. A quien todavía no te sigue, el comando se lo dice.',
          'Para consultar a otra persona Twitch pide su ID, no su nombre: el [subcomando](/docs/subcommands) `!idusuario` lo busca. No hace falta escribir la `@`.',
          'Para cambiar el mensaje, edita solo el texto: lo que está entre llaves es lo que el bot completa.',
        ],
      },
      en: {
        title: '!followage command: how long they have followed you',
        summary: 'Viewers see how long they have followed your channel with !followage, and look up someone else with !followageof.',
        steps: presetSteps('en', ['followage', 'followage-of']),
        conversation: [
          {
            kind: 'chat', user: 'viewer', message: '!followage',
            replies: [{ shown: '💜 @ana has followed @streamer for 2 years, 4 months, 11 days, 1 hour, 20 minutes and 8 seconds! Thanks for being part of the community.', pattern: '^💜 @ana has followed @streamer for \\d+ years?.* and \\d+ [a-z]+! Thanks for being part of the community\\.$' }],
          },
          { kind: 'chat', user: 'broadcaster', message: '!followage', replies: ['You own this channel, so you cannot follow yourself! 😄'] },
          {
            kind: 'chat', user: 'viewer', message: '!followageof beto',
            replies: [{ shown: '💜 beto has followed the channel for 2 years, 4 months, 11 days, 1 hour, 21 minutes and 3 seconds', pattern: '^💜 beto has followed the channel for \\d+ years?.* and \\d+ [a-z]+$' }],
          },
        ],
        notes: [
          'It asks Twitch since when that person follows the channel, with [Get Channel Followers](https://dev.twitch.tv/docs/api/reference/#get-channel-followers) and your token, which already has the permission.',
          '[`compareDate`](/docs/functions#compareDate) writes the time that has passed until now. Whoever does not follow you yet is told so.',
          'To look up someone else, Twitch wants their ID, not their name: the [subcommand](/docs/subcommands) `!userid` finds it. The `@` is not needed.',
          'To change the message, edit only the text: what is in braces is what the bot fills in.',
        ],
      },
    },
  },
  {
    id: 'uptime',
    group: 'apis',
    topics: ['commands', 'requests'],
    presets: ['uptime', 'viewers'],
    online: true,
    api: [
      { method: 'GET', url: 'https://api.twitch.tv/helix/streams', status: 200, json: { data: [{ user_login: 'streamer', type: 'live', viewer_count: 42, started_at: '2026-12-20T20:00:00Z' }] } },
    ],
    content: {
      es: {
        title: 'Comando !uptime: hace cuánto estás en vivo',
        summary: 'Tu chat ve hace cuánto empezó el stream con !uptime y cuánta gente lo mira con !viewers.',
        steps: presetSteps('es', ['uptime', 'viewers']),
        conversation: [
          { kind: 'chat', user: 'viewer', message: '!uptime', replies: [{ shown: '🔴 En vivo desde hace 2 horas, 13 minutos y 40 segundos', pattern: '^🔴 En vivo desde hace .*\\d+ [a-zí]+$' }] },
          { kind: 'chat', user: 'viewer2', message: '!viewers', replies: ['👀 Espectadores: 42'] },
        ],
        notes: [
          'Los dos le preguntan a Twitch por tu stream con [Get Streams](https://dev.twitch.tv/docs/api/reference/#get-streams), que no necesita ningún permiso.',
          'Si no estás en vivo, Twitch no devuelve nada y el [`if`](/docs/functions#if) responde «El stream está offline».',
          '[`compareDate`](/docs/functions#compareDate) escribe el tiempo desde que empezó el stream.',
          'Twitch puede tardar unos minutos en contar que empezaste o terminaste, y en actualizar cuánta gente te mira.',
        ],
      },
      en: {
        title: '!uptime command: how long you have been live',
        summary: 'Your chat sees how long ago the stream started with !uptime, and how many people are watching with !viewers.',
        steps: presetSteps('en', ['uptime', 'viewers']),
        conversation: [
          { kind: 'chat', user: 'viewer', message: '!uptime', replies: [{ shown: '🔴 Live for 2 hours, 13 minutes and 40 seconds', pattern: '^🔴 Live for .*\\d+ [a-z]+$' }] },
          { kind: 'chat', user: 'viewer2', message: '!viewers', replies: ['👀 Viewers: 42'] },
        ],
        notes: [
          'Both ask Twitch about your stream with [Get Streams](https://dev.twitch.tv/docs/api/reference/#get-streams), which needs no permission.',
          'When you are not live, Twitch returns nothing and the [`if`](/docs/functions#if) answers "The stream is offline".',
          '[`compareDate`](/docs/functions#compareDate) writes the time since the stream started.',
          'Twitch may take a few minutes to say that you started or ended, and to update how many people are watching.',
        ],
      },
    },
  },
  {
    id: 'stream-info',
    group: 'apis',
    topics: ['commands', 'requests', 'subcommands'],
    presets: ['title', 'category'],
    api: [
      { method: 'GET', url: 'https://api.twitch.tv/helix/games', status: 200, json: { data: [{ id: '516575', name: 'VALORANT', box_art_url: '' }] } },
      { method: 'PATCH', url: 'https://api.twitch.tv/helix/channels', status: 204 },
    ],
    content: {
      es: {
        title: 'Cambiar el título y la categoría desde el chat',
        summary: 'Dos comandos para moderadores que usan la API de Twitch con tu cuenta, uno de ellos con un subcomando en el body.',
        steps: presetSteps('es', ['title', 'category']),
        conversation: [
          { kind: 'chat', user: 'mod', message: '!titulo Rankeds con el chat', replies: ['✏️ Título nuevo: Rankeds con el chat'] },
          { kind: 'chat', user: 'mod', message: '!juego VALORANT', replies: ['🎮 Categoría nueva: VALORANT'] },
        ],
        notes: [
          'Los dos llaman a [Modify Channel Information](https://dev.twitch.tv/docs/api/reference/#modify-channel-information) de Twitch con tu token (`{TWITCH_USER_ACCESS_TOKEN}`), que tiene el permiso `channel:manage:broadcast`. En el header `Authorization`, el token va después de `Bearer` y un espacio: el bot no lo agrega.',
          'Twitch pide el ID de la categoría, no su nombre: el subcomando `!idjuego` lo busca con [Get Games](https://dev.twitch.tv/docs/api/reference/#get-games) y `!juego` lo usa en el body con `{command=(!idjuego {juego})}`. Si la categoría no existe responde `unknown`, que Twitch rechaza: así `!juego` avisa del error y no cambia nada.',
          '`{VALUE}` es todo lo que escribiste después de `!titulo`, así que el título también puede tener `/`.',
        ],
      },
      en: {
        title: 'Change the title and category from the chat',
        summary: 'Two moderator commands that use the Twitch API with your account, one of them with a subcommand in its body.',
        steps: presetSteps('en', ['title', 'category']),
        conversation: [
          { kind: 'chat', user: 'mod', message: '!title Ranked with chat', replies: ['✏️ New title: Ranked with chat'] },
          { kind: 'chat', user: 'mod', message: '!game VALORANT', replies: ['🎮 New category: VALORANT'] },
        ],
        notes: [
          'Both call Twitch\'s [Modify Channel Information](https://dev.twitch.tv/docs/api/reference/#modify-channel-information) with your token (`{TWITCH_USER_ACCESS_TOKEN}`), which has the `channel:manage:broadcast` permission. In the `Authorization` header, the token goes after `Bearer` and a space: the bot does not add it.',
          'Twitch wants the category ID, not its name: the `!gameid` subcommand finds it with [Get Games](https://dev.twitch.tv/docs/api/reference/#get-games) and `!game` uses it in the body with `{command=(!gameid {game})}`. When the category does not exist it answers `unknown`, which Twitch refuses: so `!game` shows its error and changes nothing.',
          '`{VALUE}` is everything typed after `!title`, so the title can also contain `/`.',
        ],
      },
    },
  },
  {
    id: 'mod-commands',
    group: 'apis',
    topics: ['commands', 'requests'],
    presets: ['timeout', 'ban', 'unban', 'slow', 'slow-off', 'clear-chat'],
    api: [
      { method: 'GET', url: 'https://api.twitch.tv/helix/users', status: 200, json: { data: [{ id: '9001', login: 'beto', display_name: 'Beto' }] } },
      { method: 'POST', url: 'https://api.twitch.tv/helix/moderation/bans', status: 200, json: { data: [{ user_id: '9001' }] } },
      { method: 'DELETE', url: 'https://api.twitch.tv/helix/moderation/bans', status: 204, json: null },
      { method: 'PATCH', url: 'https://api.twitch.tv/helix/chat/settings', status: 200, json: { data: [{ slow_mode: true, slow_mode_wait_time: 10 }] } },
      { method: 'DELETE', url: 'https://api.twitch.tv/helix/moderation/chat', status: 204, json: null },
    ],
    content: {
      es: {
        title: 'Comandos para moderadores: timeout, ban y modo lento',
        summary: 'Tus moderadores dan timeouts y bans, activan el modo lento y limpian el chat con comandos del bot.',
        steps: presetSteps('es', ['timeout', 'ban', 'unban', 'slow', 'slow-off', 'clear-chat']),
        conversation: [
          { kind: 'chat', user: 'mod', message: '!timeout beto / 60', replies: ['⏳ beto tiene un timeout de 60 segundos'] },
          { kind: 'chat', user: 'mod', message: '!ban beto', replies: ['🔨 beto tiene un ban'] },
          { kind: 'chat', user: 'mod', message: '!unban beto', replies: ['✅ beto puede volver a escribir'] },
          { kind: 'chat', user: 'mod', message: '!lento 10', replies: ['🐢 Modo lento: un mensaje cada 10 segundos'] },
          { kind: 'chat', user: 'mod', message: '!lentooff', replies: ['Modo lento desactivado'] },
          { kind: 'chat', user: 'mod', message: '!limpiar', replies: ['🧹 Chat limpio'] },
          { kind: 'chat', user: 'viewer', message: '!ban beto', replies: ['You are not allowed to do that'] },
        ],
        notes: [
          'Para `!timeout`, `!ban` y `!unban`, la cuenta de tu bot tiene que ser moderadora: escribe `/mod` y su nombre en tu chat. Si el bot es tu propia cuenta, no hace falta.',
          'Twitch ya trae los suyos, que se escriben con una barra: `/timeout`, `/ban`, `/unban`, `/slow` y `/clear`. Los del bot sirven para que quede dicho en el chat y para usarlos desde otros comandos.',
          'Crea solo los que vayas a usar: cada uno funciona por su cuenta.',
          'En los presets también están el chat solo para seguidores, para suscriptores o con emotes, el modo escudo, las advertencias y las palabras bloqueadas.',
          'Tus moderadores también pueden [cambiar el título y la categoría](/docs/recipes/stream-info), hacer un [shoutout](/docs/recipes/shoutout) y, si los dejas, [crear comandos desde el chat](/docs/builtins#admin).',
        ],
      },
      en: {
        title: 'Mod commands: timeout, ban, and slow mode',
        summary: 'Your moderators time out and ban people, turn on slow mode, and clear the chat with commands of the bot.',
        steps: presetSteps('en', ['timeout', 'ban', 'unban', 'slow', 'slow-off', 'clear-chat']),
        conversation: [
          { kind: 'chat', user: 'mod', message: '!timeout beto / 60', replies: ['⏳ beto is timed out for 60 seconds'] },
          { kind: 'chat', user: 'mod', message: '!ban beto', replies: ['🔨 beto is banned'] },
          { kind: 'chat', user: 'mod', message: '!unban beto', replies: ['✅ beto can chat again'] },
          { kind: 'chat', user: 'mod', message: '!slow 10', replies: ['🐢 Slow mode: one message every 10 seconds'] },
          { kind: 'chat', user: 'mod', message: '!slowoff', replies: ['Slow mode off'] },
          { kind: 'chat', user: 'mod', message: '!clearchat', replies: ['🧹 Chat cleared'] },
          { kind: 'chat', user: 'viewer', message: '!ban beto', replies: ['You are not allowed to do that'] },
        ],
        notes: [
          'For `!timeout`, `!ban`, and `!unban`, your bot\'s account must be a moderator: type `/mod` and its name in your chat. If the bot is your own account, there is no need.',
          'Twitch already has its own, typed with a slash: `/timeout`, `/ban`, `/unban`, `/slow`, and `/clear`. The bot\'s are useful to say it in chat and to use them from other commands.',
          'Create only the ones you will use: each one works by itself.',
          'The presets also have followers-only, subscribers-only, and emote-only chat, shield mode, warnings, and blocked words.',
          'Your moderators can also [change the title and the category](/docs/recipes/stream-info), give a [shoutout](/docs/recipes/shoutout), and, if you let them, [create commands from the chat](/docs/builtins#admin).',
        ],
      },
    },
  },
  {
    id: 'clip',
    group: 'apis',
    topics: ['requests', 'functions'],
    online: true,
    api: [
      { method: 'POST', url: 'https://api.twitch.tv/helix/clips', status: 202, json: { data: [{ id: 'AwkwardHelplessSalamanderSwiftRage', edit_url: 'https://clips.twitch.tv/AwkwardHelplessSalamanderSwiftRage/edit' }] } },
    ],
    content: {
      es: {
        title: 'Clip desde el chat',
        summary: 'Crea un clip con la cuenta del bot, con el stream en vivo.',
        steps: [
          ...presetSteps('es', ['clip']),
        ],
        conversation: [
          { kind: 'chat', user: 'subscriber', message: '!clip', replies: ['🎬⏳ Creando el clip: en 20 segundos les paso el link'] },
          { kind: 'wait', seconds: 20, replies: ['🎬 Clip: https://clips.twitch.tv/AwkwardHelplessSalamanderSwiftRage'] },
        ],
        notes: [
          'El bot tiene el permiso `clips:edit`, así que el request usa su token: `{TWITCH_BOT_ACCESS_TOKEN}`.',
          'Twitch solo crea clips con el stream en vivo: si no, contesta con el error 404, y el texto de error del request lo explica con `{ENDPOINT_ERROR.status}`.',
          'Twitch contesta enseguida con el ID, pero tarda unos segundos en procesar el clip: si abren el link antes, Twitch dice que no se puede ver. Por eso el link sale 20 segundos después, con `{delay=(...)}`.',
          'Twitch contesta aunque después no pueda crear el clip. Si el link nunca abre, revisa en Twitch que la cuenta del bot pueda hacer clips en tu canal: los clips se pueden desactivar o limitar en la configuración del canal.',
          'Lo pueden usar suscriptores, VIPs y moderadores (cada casilla por separado), para que no se llene de clips.',
        ],
      },
      en: {
        title: 'Clip from the chat',
        summary: 'Creates a clip with the bot\'s account, only while the stream is live.',
        steps: [
          ...presetSteps('en', ['clip']),
        ],
        conversation: [
          { kind: 'chat', user: 'subscriber', message: '!clip', replies: ['🎬⏳ Making the clip: the link is coming in 20 seconds'] },
          { kind: 'wait', seconds: 20, replies: ['🎬 Clip: https://clips.twitch.tv/AwkwardHelplessSalamanderSwiftRage'] },
        ],
        notes: [
          'The bot has the `clips:edit` permission, so the request uses its token: `{TWITCH_BOT_ACCESS_TOKEN}`.',
          'Twitch only makes clips while the stream is live: otherwise it answers with the error 404, and the error text of the request explains it with `{ENDPOINT_ERROR.status}`.',
          'Twitch answers right away with the ID, but takes a few seconds to process the clip: opened before that, Twitch says it cannot be viewed. That is why the link goes out 20 seconds later, with `{delay=(...)}`.',
          'Twitch answers even when it cannot make the clip later. If the link never opens, check on Twitch that the bot\'s account can make clips on your channel: clips can be turned off or limited in the channel\'s settings.',
          'Subscribers, VIPs, and moderators can use it (each box on its own), so it does not fill up with clips.',
        ],
      },
    },
  },
  {
    id: 'discord-clips',
    group: 'apis',
    topics: ['discord', 'requests'],
    online: true,
    api: [
      { method: 'POST', url: 'https://api.twitch.tv/helix/clips', status: 202, json: { data: [{ id: 'AwkwardHelplessSalamanderSwiftRage', edit_url: 'https://clips.twitch.tv/AwkwardHelplessSalamanderSwiftRage/edit' }] } },
    ],
    content: {
      es: {
        title: 'Compartir tus clips de Twitch en Discord',
        summary: 'Cada clip que se hace con !clip aparece solo en tu canal de Discord.',
        steps: [
          ...presetSteps('es', ['clip']).map((step) => ({
            ...step,
            discord: { message: '{delay=(20 / 🎬 Clip nuevo de {USER.displayName}: https://clips.twitch.tv/{ENDPOINT_RESPONSE.data.0.id})}' },
          })),
        ],
        conversation: [
          { kind: 'chat', user: 'subscriber', message: '!clip', replies: ['🎬⏳ Creando el clip: en 20 segundos les paso el link'] },
          { kind: 'wait', seconds: 20, replies: ['🎬 Clip: https://clips.twitch.tv/AwkwardHelplessSalamanderSwiftRage'], discord: ['🎬 Clip nuevo de Carla: https://clips.twitch.tv/AwkwardHelplessSalamanderSwiftRage'] },
        ],
        notes: [
          'Primero conecta tu canal en **Ajustes → Discord**: la [guía de Discord](/docs/discord#connect) dice de dónde sacar el enlace.',
          'El comando es el `!clip` que ya viene listo ([receta](/docs/recipes/clip)): edítalo, abre **Avanzado**, marca **Enviar a Discord** y escribe el mensaje.',
          'El mensaje sale con `{delay=(...)}` para que llegue junto con el link, cuando el clip ya se puede ver. A Discord no va el aviso de que se está creando.',
        ],
      },
      en: {
        title: 'Share your Twitch clips in Discord',
        summary: 'Every clip made with !clip shows up in your Discord channel.',
        steps: [
          ...presetSteps('en', ['clip']).map((step) => ({
            ...step,
            discord: { message: '{delay=(20 / 🎬 New clip by {USER.displayName}: https://clips.twitch.tv/{ENDPOINT_RESPONSE.data.0.id})}' },
          })),
        ],
        conversation: [
          { kind: 'chat', user: 'subscriber', message: '!clip', replies: ['🎬⏳ Making the clip: the link is coming in 20 seconds'] },
          { kind: 'wait', seconds: 20, replies: ['🎬 Clip: https://clips.twitch.tv/AwkwardHelplessSalamanderSwiftRage'], discord: ['🎬 New clip by Carla: https://clips.twitch.tv/AwkwardHelplessSalamanderSwiftRage'] },
        ],
        notes: [
          'Connect your channel first in **Settings → Discord**: the [Discord guide](/docs/discord#connect) says where to get the link.',
          'The command is the `!clip` that comes ready ([recipe](/docs/recipes/clip)): edit it, open **Advanced**, check **Send to Discord**, and write the message.',
          'The message goes out with `{delay=(...)}` so it arrives with the link, once the clip can be watched. The notice that it is being made does not go to Discord.',
        ],
      },
    },
  },
  {
    id: 'discord-live',
    group: 'events',
    topics: ['discord', 'events'],
    content: {
      es: {
        title: 'Avisar en Discord cuando empiezas stream',
        summary: 'Un mensaje en tu Discord, con título y categoría, apenas arranca el stream.',
        steps: [
          { kind: 'event', key: 'onstreamonline', action: '🔴 ¡Arrancó el stream!', discord: { message: '@everyone 🔴 ¡Estoy en vivo! {DATA.title} ({DATA.category_name}) https://twitch.tv/{DATA.broadcaster_user_login}' }, cooldown: 900 },
        ],
        conversation: [
          { kind: 'event', type: 'stream.online', data: { broadcaster_user_id: '1001', broadcaster_user_login: 'streamer', broadcaster_user_name: 'Streamer', type: 'live', started_at: '2026-12-07T20:00:00Z' }, replies: ['🔴 ¡Arrancó el stream!'], discord: ['@everyone 🔴 ¡Estoy en vivo! Subiendo a Diamante (VALORANT) https://twitch.tv/streamer'] },
        ],
        notes: [
          'Primero conecta tu canal en **Ajustes → Discord**: la [guía de Discord](/docs/discord#connect) dice de dónde sacar el enlace.',
          'En **Eventos**, en **Stream online**, marca **Enviar a Discord**. El chat de Twitch recibe la acción y Discord tu mensaje.',
          'La **Espera** de 900 segundos (15 minutos) evita un segundo aviso si el stream se corta y vuelve.',
          '`@everyone` avisa a todo tu servidor. Quítalo, o usa `@here`, si prefieres molestar menos.',
          '`{DATA.title}` y `{DATA.category_name}` son el título y la categoría que tiene tu canal al empezar.',
        ],
        api: [
          { method: 'GET', url: 'https://api.twitch.tv/helix/channels', status: 200, json: { data: [{ broadcaster_id: '1001', title: 'Subiendo a Diamante', game_name: 'VALORANT' }] } },
        ],
      },
      en: {
        title: 'Post in Discord when your stream starts',
        summary: 'A message in your Discord, with the title and category, as soon as the stream starts.',
        steps: [
          { kind: 'event', key: 'onstreamonline', action: '🔴 The stream is live!', discord: { message: '@everyone 🔴 I am live! {DATA.title} ({DATA.category_name}) https://twitch.tv/{DATA.broadcaster_user_login}' }, cooldown: 900 },
        ],
        conversation: [
          { kind: 'event', type: 'stream.online', data: { broadcaster_user_id: '1001', broadcaster_user_login: 'streamer', broadcaster_user_name: 'Streamer', type: 'live', started_at: '2026-12-07T20:00:00Z' }, replies: ['🔴 The stream is live!'], discord: ['@everyone 🔴 I am live! Road to Diamond (VALORANT) https://twitch.tv/streamer'] },
        ],
        notes: [
          'Connect your channel first in **Settings → Discord**: the [Discord guide](/docs/discord#connect) says where to get the link.',
          'In **Events**, under **Stream online**, check **Send to Discord**. Twitch chat gets the action and Discord your message.',
          'The **Wait** of 900 seconds (15 minutes) prevents a second post if the stream drops and comes back.',
          '`@everyone` notifies your whole server. Remove it, or use `@here`, to be quieter.',
          '`{DATA.title}` and `{DATA.category_name}` are the title and category your channel has when it starts.',
        ],
        api: [
          { method: 'GET', url: 'https://api.twitch.tv/helix/channels', status: 200, json: { data: [{ broadcaster_id: '1001', title: 'Road to Diamond', game_name: 'VALORANT' }] } },
        ],
      },
    },
  },
  {
    id: 'temporary-vip',
    group: 'apis',
    topics: ['lists', 'events', 'requests', 'subcommands'],
    api: [
      { method: 'POST', url: 'https://api.twitch.tv/helix/channels/vips', status: 204 },
      { method: 'DELETE', url: 'https://api.twitch.tv/helix/channels/vips', status: 204 },
    ],
    content: {
      es: {
        title: 'VIP por una semana',
        summary: 'Una recompensa que da VIP, una lista que lo recuerda y lo saca solo a los 7 días.',
        steps: [
          {
            kind: 'command',
            aliases: ['darvip'],
            subcommand: true,
            response: '{silent=({addlistitem=(vips, {"key":"{userid}","value":"{usuario}"})})}👑 {usuario} es VIP por 7 días',
            description: 'Da VIP y anota a la persona en la lista vips',
            request: {
              method: 'POST',
              url: 'https://api.twitch.tv/helix/channels/vips?broadcaster_id={TWITCH_BROADCASTER_ID}&user_id={userid}',
              headers: TWITCH_HEADERS_USER,
              error: 'No pude darle VIP a {usuario} (error {ENDPOINT_ERROR.status})',
            },
          },
          {
            kind: 'command',
            aliases: ['quitarvip'],
            subcommand: true,
            response: '{usuario} ya no es VIP. ¡Gracias por acompañar! 💜',
            description: 'Saca el VIP',
            request: {
              method: 'DELETE',
              url: 'https://api.twitch.tv/helix/channels/vips?broadcaster_id={TWITCH_BROADCASTER_ID}&user_id={userid}',
              headers: TWITCH_HEADERS_USER,
              error: '{if=({ENDPOINT_ERROR.status} == 422 / true / false)}',
            },
          },
          { kind: 'list', name: 'vips', expiration: { minutes: 10080, action: '{command=(!quitarvip userid={ITEM.key} / usuario={ITEM.value})}' } },
          { kind: 'event', key: 'VIP por una semana', reward: true, action: '{command=(!darvip userid={DATA.user_id} / usuario={DATA.user_name})}' },
        ],
        conversation: [
          { kind: 'event', type: 'channel.channel_points_custom_reward_redemption.add', data: { user_id: '111', user_login: 'ana', user_name: 'Ana', user_input: '', reward: { id: 'r4', title: 'VIP por una semana', cost: 50000 } }, replies: ['👑 Ana es VIP por 7 días'] },
          { kind: 'expire', list: 'vips', replies: ['Ana ya no es VIP. ¡Gracias por acompañar! 💜'] },
        ],
        notes: [
          'La recompensa llama a `!darvip` con el ID y el nombre de quien canjeó (`{DATA.user_id}`, `{DATA.user_name}`), pasados por nombre: `userid=... / usuario=...`.',
          '`!darvip` usa [Add Channel VIP](https://dev.twitch.tv/docs/api/reference/#add-channel-vip) con tu token (permiso `channel:manage:vips`) y anota a la persona en la lista `vips`.',
          'La lista `vips` vence a los 7 días (10080 minutos): para cada elemento vencido corre `!quitarvip`, con el elemento en `{ITEM.key}` y `{ITEM.value}`.',
          'Si Twitch responde 422 (la persona ya no es VIP), la acción responde `true`: el elemento se borra sin mensaje. Si responde `false` o falla, el elemento queda y se reintenta en la próxima revisión. El bot revisa una vez por día, así que puede tardar hasta un día más.',
        ],
      },
      en: {
        title: 'VIP for a week',
        summary: 'A reward that gives VIP, and a list that remembers it and removes it by itself after 7 days.',
        steps: [
          {
            kind: 'command',
            aliases: ['givevip'],
            subcommand: true,
            response: '{silent=({addlistitem=(vips, {"key":"{userid}","value":"{user}"})})}👑 {user} is VIP for 7 days',
            description: 'Gives VIP and adds the person to the vips list',
            request: {
              method: 'POST',
              url: 'https://api.twitch.tv/helix/channels/vips?broadcaster_id={TWITCH_BROADCASTER_ID}&user_id={userid}',
              headers: TWITCH_HEADERS_USER,
              error: 'Could not give VIP to {user} (error {ENDPOINT_ERROR.status})',
            },
          },
          {
            kind: 'command',
            aliases: ['removevip'],
            subcommand: true,
            response: '{user} is no longer VIP. Thanks for being here! 💜',
            description: 'Removes the VIP',
            request: {
              method: 'DELETE',
              url: 'https://api.twitch.tv/helix/channels/vips?broadcaster_id={TWITCH_BROADCASTER_ID}&user_id={userid}',
              headers: TWITCH_HEADERS_USER,
              error: '{if=({ENDPOINT_ERROR.status} == 422 / true / false)}',
            },
          },
          { kind: 'list', name: 'vips', expiration: { minutes: 10080, action: '{command=(!removevip userid={ITEM.key} / user={ITEM.value})}' } },
          { kind: 'event', key: 'VIP for a week', reward: true, action: '{command=(!givevip userid={DATA.user_id} / user={DATA.user_name})}' },
        ],
        conversation: [
          { kind: 'event', type: 'channel.channel_points_custom_reward_redemption.add', data: { user_id: '111', user_login: 'ana', user_name: 'Ana', user_input: '', reward: { id: 'r4', title: 'VIP for a week', cost: 50000 } }, replies: ['👑 Ana is VIP for 7 days'] },
          { kind: 'expire', list: 'vips', replies: ['Ana is no longer VIP. Thanks for being here! 💜'] },
        ],
        notes: [
          'The reward calls `!givevip` with the ID and the name of whoever redeemed it (`{DATA.user_id}`, `{DATA.user_name}`), passed by name: `userid=... / user=...`.',
          '`!givevip` uses [Add Channel VIP](https://dev.twitch.tv/docs/api/reference/#add-channel-vip) with your token (permission `channel:manage:vips`) and adds the person to the `vips` list.',
          'The `vips` list expires after 7 days (10080 minutes): for each expired item it runs `!removevip`, with the item in `{ITEM.key}` and `{ITEM.value}`.',
          'If Twitch answers 422 (the person is no longer VIP), the action answers `true`: the item is removed without a message. If it answers `false` or fails, the item stays and is tried again on the next check. The bot checks once a day, so it may take up to a day longer.',
        ],
      },
    },
  },
  {
    id: 'follow-alert',
    group: 'overlay',
    topics: ['overlay', 'events'],
    content: {
      es: {
        title: 'Alerta de follow con GIF, sonido y texto',
        summary: 'Cuando alguien sigue el canal, el stream muestra un GIF con su sonido y un agradecimiento con su nombre.',
        steps: [
          {
            kind: 'overlay',
            trigger: { event: 'onfollow' },
            elements: [
              { type: 'media', file: 'follow.gif', duration: 6 },
              { type: 'media', file: 'follow.mp3', volume: 60, duration: 6 },
              { type: 'text', text: '¡Gracias por el follow, {DATA.user_name}! 💜', style: 'outline', size: 64, duration: 6 },
            ],
          },
        ],
        conversation: [
          { kind: 'event', type: 'channel.follow', data: { user_id: '111', user_login: 'ana', user_name: 'Ana', followed_at: '2026-12-07T20:00:00Z' }, replies: [], overlay: 'el GIF y su sonido, con «¡Gracias por el follow, Ana! 💜» abajo, durante 6 segundos' },
        ],
        notes: [
          'Sube `follow.gif` y `follow.mp3` con **Elige un archivo** de cada elemento: quedan en la biblioteca del canal para usarlos en otros disparadores.',
          'Para mostrar la alerta en el stream, agrega el overlay del panel como **fuente de navegador** en OBS: [Agregarlo a OBS](/docs/overlay#setup).',
          'Los tres elementos arrancan juntos (sin espera) y duran 6 segundos. Arrastra cada caja en el lienzo para ubicarla; el sonido no tiene caja.',
          '`{DATA.user_name}` es el nombre de quien siguió el canal. Para agradecer también en el chat, suma la receta [Agradecer follows, subs, regalos, bits y raids](/docs/recipes/thanks).',
          'Antes de guardar, pruébala con **Probar alerta** en la pestaña **Vista previa** del lienzo.',
        ],
      },
      en: {
        title: 'Follow alert with a GIF, a sound, and a text',
        summary: 'When someone follows the channel, the stream shows a GIF with its sound and a thank-you with their name.',
        steps: [
          {
            kind: 'overlay',
            trigger: { event: 'onfollow' },
            elements: [
              { type: 'media', file: 'follow.gif', duration: 6 },
              { type: 'media', file: 'follow.mp3', volume: 60, duration: 6 },
              { type: 'text', text: 'Thanks for the follow, {DATA.user_name}! 💜', style: 'outline', size: 64, duration: 6 },
            ],
          },
        ],
        conversation: [
          { kind: 'event', type: 'channel.follow', data: { user_id: '111', user_login: 'ana', user_name: 'Ana', followed_at: '2026-12-07T20:00:00Z' }, replies: [], overlay: 'the GIF and its sound, with “Thanks for the follow, Ana! 💜” under it, for 6 seconds' },
        ],
        notes: [
          'Upload `follow.gif` and `follow.mp3` with each element\'s **Choose a file**: they stay in the channel\'s library for other triggers.',
          'To show the alert on stream, add the panel overlay as a **browser source** in OBS: [Add it to OBS](/docs/overlay#setup).',
          'The three elements start together (no delay) and last 6 seconds. Drag each box on the canvas to place it; the sound has no box.',
          '`{DATA.user_name}` is the name of whoever followed. To thank them in the chat too, add the recipe [Thank follows, subs, gifts, bits, and raids](/docs/recipes/thanks).',
          'Before saving, try it with **Test alert** in the canvas\'s **Preview** tab.',
        ],
      },
    },
  },
  {
    id: 'sub-alert',
    group: 'overlay',
    topics: ['overlay', 'events'],
    content: {
      es: {
        title: 'Alertas de sub y de subs regaladas',
        summary: 'Un video para cada suscripción y un GIF para los regalos, con un texto al estilo TikTok.',
        steps: [
          {
            kind: 'overlay',
            trigger: { event: 'onsub' },
            elements: [
              { type: 'media', file: 'sub.webm', volume: 80, duration: 8 },
              { type: 'text', text: '{DATA.user_name} se suscribió 💜', style: 'tiktok', size: 56, delay: 1, duration: 7 },
            ],
          },
          {
            kind: 'overlay',
            trigger: { event: 'ongift' },
            elements: [
              { type: 'media', file: 'regalo.gif', duration: 6 },
              { type: 'text', text: '🎁 {DATA.user_name} regaló {DATA.total} subs', style: 'tiktok', size: 56, duration: 6 },
            ],
          },
        ],
        conversation: [
          { kind: 'event', type: 'channel.subscribe', data: { user_id: '222', user_login: 'beto', user_name: 'Beto', tier: '1000', is_gift: false }, replies: [], overlay: 'el video y, un segundo después, «Beto se suscribió 💜»' },
          { kind: 'event', type: 'channel.subscription.gift', data: { user_id: '333', user_login: 'carla', user_name: 'Carla', total: 5, tier: '1000', is_anonymous: false }, replies: [], overlay: 'el GIF con «🎁 Carla regaló 5 subs»' },
        ],
        notes: [
          'Un video con sonido es un solo elemento: el volumen es el del video.',
          'Para mostrar estas alertas en el stream, agrega el overlay del panel como **fuente de navegador** en OBS: [Agregarlo a OBS](/docs/overlay#setup).',
          'El texto del sub tiene 1 segundo de espera, así aparece cuando el video ya arrancó.',
          'El overlay no corre funciones: muestra los datos como llegan. El tier llega como `1000`, `2000` o `3000`; para mostrarlo como 1, 2 o 3, calcúlalo en el chat como en la receta [Agradecer follows, subs, regalos, bits y raids](/docs/recipes/thanks).',
          'En un regalo anónimo `{DATA.user_name}` llega vacío y el texto empieza con «regaló».',
          'Twitch también manda un `onsub` por cada sub regalada: con 5 regaladas se ven 5 alertas de sub después de la del regalo. Activa **Esperar su turno** en los dos disparadores para que salgan de a una, o usa las [alertas base](/docs/overlay#base-alerts), que saltean las regaladas.',
        ],
      },
      en: {
        title: 'Sub and gifted sub alerts',
        summary: 'A video for each subscription and a GIF for gifts, with a TikTok-style text.',
        steps: [
          {
            kind: 'overlay',
            trigger: { event: 'onsub' },
            elements: [
              { type: 'media', file: 'sub.webm', volume: 80, duration: 8 },
              { type: 'text', text: '{DATA.user_name} just subscribed 💜', style: 'tiktok', size: 56, delay: 1, duration: 7 },
            ],
          },
          {
            kind: 'overlay',
            trigger: { event: 'ongift' },
            elements: [
              { type: 'media', file: 'gift.gif', duration: 6 },
              { type: 'text', text: '🎁 {DATA.user_name} gifted {DATA.total} subs', style: 'tiktok', size: 56, duration: 6 },
            ],
          },
        ],
        conversation: [
          { kind: 'event', type: 'channel.subscribe', data: { user_id: '222', user_login: 'beto', user_name: 'Beto', tier: '1000', is_gift: false }, replies: [], overlay: 'the video and, a second later, “Beto just subscribed 💜”' },
          { kind: 'event', type: 'channel.subscription.gift', data: { user_id: '333', user_login: 'carla', user_name: 'Carla', total: 5, tier: '1000', is_anonymous: false }, replies: [], overlay: 'the GIF with “🎁 Carla gifted 5 subs”' },
        ],
        notes: [
          'A video with sound is a single element: the volume is the video\'s.',
          'To show these alerts on stream, add the panel overlay as a **browser source** in OBS: [Add it to OBS](/docs/overlay#setup).',
          'The sub text waits 1 second, so it shows once the video has started.',
          'The overlay runs no functions: it shows the data as it arrives. The tier arrives as `1000`, `2000`, or `3000`; to show it as 1, 2, or 3, work it out in the chat as in the recipe [Thank follows, subs, gifts, bits, and raids](/docs/recipes/thanks).',
          'In an anonymous gift `{DATA.user_name}` is empty and the text starts with “gifted”.',
          'Twitch also sends an `onsub` for each gifted sub: 5 gifted subs show 5 sub alerts after the gift one. Turn on **Wait its turn** on both triggers so they show one at a time, or use the [base alerts](/docs/overlay#base-alerts), which skip the gifted ones.',
        ],
      },
    },
  },
  {
    id: 'raid-alert',
    group: 'overlay',
    topics: ['overlay', 'events'],
    content: {
      es: {
        title: 'Alerta de raid que se lee en voz alta',
        summary: 'Una imagen y un cartel con quién llegó y con cuántas personas, leído por la voz del stream.',
        steps: [
          {
            kind: 'overlay',
            trigger: { event: 'onraid' },
            elements: [
              { type: 'media', file: 'raid.png', duration: 10 },
              { type: 'text', text: '🚀 ¡Raid de {DATA.from_broadcaster_user_name} con {DATA.viewers} personas!', style: 'box', size: 56, duration: 10, tts: true, ttsVolume: 80 },
            ],
          },
        ],
        conversation: [
          { kind: 'event', type: 'channel.raid', data: { from_broadcaster_user_id: '444', from_broadcaster_user_login: 'dani', from_broadcaster_user_name: 'Dani', viewers: 42 }, replies: [], overlay: 'la imagen y «🚀 ¡Raid de Dani con 42 personas!», que además se lee en voz alta' },
        ],
        notes: [
          'En un raid, quien llega es `{DATA.from_broadcaster_user_name}`: la página [Eventos](/docs/events#list) lista los datos de cada evento.',
          '**Leer en voz alta (TTS)** usa las voces de la computadora donde corre OBS; ver [Texto a voz y voces](/docs/overlay#tts).',
          'El estilo **Caja** pone todo el texto sobre un fondo, para que se lea sobre cualquier juego.',
        ],
      },
      en: {
        title: 'Raid alert read aloud',
        summary: 'An image and a banner with who arrived and with how many people, read by the stream\'s voice.',
        steps: [
          {
            kind: 'overlay',
            trigger: { event: 'onraid' },
            elements: [
              { type: 'media', file: 'raid.png', duration: 10 },
              { type: 'text', text: '🚀 Raid from {DATA.from_broadcaster_user_name} with {DATA.viewers} people!', style: 'box', size: 56, duration: 10, tts: true, ttsVolume: 80 },
            ],
          },
        ],
        conversation: [
          { kind: 'event', type: 'channel.raid', data: { from_broadcaster_user_id: '444', from_broadcaster_user_login: 'dani', from_broadcaster_user_name: 'Dani', viewers: 42 }, replies: [], overlay: 'the image and “🚀 Raid from Dani with 42 people!”, also read aloud' },
        ],
        notes: [
          'In a raid, whoever arrives is `{DATA.from_broadcaster_user_name}`: the [Events](/docs/events#list) page lists the data of each event.',
          '**Read aloud (TTS)** uses the voices of the computer that runs OBS; see [Text-to-speech and voices](/docs/overlay#tts).',
          'The **Box** style puts the whole text on a background, so it reads over any game.',
        ],
      },
    },
  },
  {
    id: 'bits-tts',
    group: 'overlay',
    topics: ['overlay', 'events'],
    content: {
      es: {
        title: 'Bits con su mensaje leído en voz alta',
        summary: 'Un sonido y, enseguida, el mensaje de los bits en pantalla y por la voz del stream, sin que se pisen.',
        steps: [
          {
            kind: 'overlay',
            trigger: { event: 'onbits' },
            cooldown: 15,
            elements: [
              { type: 'media', file: 'bits.mp3', volume: 70, duration: 3 },
              { type: 'text', text: '💎 {DATA.user_name}: {MESSAGE}', style: 'tiktok', size: 48, delay: 1, duration: 12, tts: true },
            ],
          },
        ],
        conversation: [
          { kind: 'event', type: 'channel.cheer', data: { user_id: '111', user_login: 'ana', user_name: 'Ana', bits: 100, message: 'Cheer100 ¡vamos!', is_anonymous: false }, replies: [], overlay: 'el sonido y, un segundo después, «💎 Ana: Cheer100 ¡vamos!», leído en voz alta' },
        ],
        notes: [
          '`{MESSAGE}` es el mensaje con el que tiraron los bits, tal como llega (con el `Cheer100`).',
          'La espera de 15 segundos hace que, si llegan varios bits seguidos, el overlay muestre el primero e ignore los demás durante ese tiempo. El chat igual los recibe.',
          'La duración del texto tiene que alcanzar para leer el mensaje entero.',
        ],
      },
      en: {
        title: 'Bits with their message read aloud',
        summary: 'A sound and, right after, the bits message on screen and through the stream\'s voice, without overlapping.',
        steps: [
          {
            kind: 'overlay',
            trigger: { event: 'onbits' },
            cooldown: 15,
            elements: [
              { type: 'media', file: 'bits.mp3', volume: 70, duration: 3 },
              { type: 'text', text: '💎 {DATA.user_name}: {MESSAGE}', style: 'tiktok', size: 48, delay: 1, duration: 12, tts: true },
            ],
          },
        ],
        conversation: [
          { kind: 'event', type: 'channel.cheer', data: { user_id: '111', user_login: 'ana', user_name: 'Ana', bits: 100, message: 'Cheer100 let\'s go!', is_anonymous: false }, replies: [], overlay: 'the sound and, a second later, “💎 Ana: Cheer100 let\'s go!”, read aloud' },
        ],
        notes: [
          '`{MESSAGE}` is the message the bits came with, as it arrives (with the `Cheer100`).',
          'The 15-second wait means that, when several cheers arrive in a row, the overlay shows the first one and ignores the rest for that long. The chat still gets them.',
          'The text must last long enough to read the whole message.',
        ],
      },
    },
  },
  {
    id: 'tts-command',
    group: 'overlay',
    topics: ['overlay', 'commands', 'functions'],
    content: {
      es: {
        title: 'Un !tts que lee el chat en voz alta',
        summary: 'Un comando que manda un mensaje a la voz del stream, sin mostrarlo en pantalla.',
        steps: [
          { kind: 'command', aliases: ['tts'], response: '🔊 {USER.displayName} mandó un mensaje a la voz{silent=({USER.displayName} dice: {VALUE})}', description: 'Lee un mensaje en voz alta en el stream' },
          {
            kind: 'overlay',
            trigger: { command: 'tts' },
            cooldown: 20,
            elements: [
              { type: 'text', text: '{SILENT_RESPONSE}', visible: false, tts: true, ttsVolume: 90, duration: 30 },
            ],
          },
        ],
        conversation: [
          { kind: 'chat', user: 'viewer', message: '!tts hola a todos', replies: ['🔊 Ana mandó un mensaje a la voz'], overlay: 'se escucha «Ana dice: hola a todos» (el texto no se ve)' },
        ],
        notes: [
          '`{silent=(...)}` arma el texto sin mandarlo al chat; el overlay lo recibe como `{SILENT_RESPONSE}`.',
          'El texto está oculto (sin **Visible en el overlay**): solo se lee. La duración tiene que alcanzar para el mensaje más largo.',
          'La espera de 20 segundos evita que un mensaje pise al anterior.',
          'Para dejarlo solo a suscriptores, pon **Quién puede usarlo** en `SUBSCRIPTOR`.',
        ],
      },
      en: {
        title: 'A !tts that reads the chat aloud',
        summary: 'A command that sends a message to the stream\'s voice, without showing it on screen.',
        steps: [
          { kind: 'command', aliases: ['tts'], response: '🔊 {USER.displayName} sent a message to the voice{silent=({USER.displayName} says: {VALUE})}', description: 'Reads a message aloud on stream' },
          {
            kind: 'overlay',
            trigger: { command: 'tts' },
            cooldown: 20,
            elements: [
              { type: 'text', text: '{SILENT_RESPONSE}', visible: false, tts: true, ttsVolume: 90, duration: 30 },
            ],
          },
        ],
        conversation: [
          { kind: 'chat', user: 'viewer', message: '!tts hello everyone', replies: ['🔊 Ana sent a message to the voice'], overlay: 'you hear “Ana says: hello everyone” (the text is not shown)' },
        ],
        notes: [
          '`{silent=(...)}` builds the text without sending it to the chat; the overlay gets it as `{SILENT_RESPONSE}`.',
          'The text is hidden (without **Visible on the overlay**): it is only read. The duration must be long enough for the longest message.',
          'The 20-second wait keeps a message from cutting off the previous one.',
          'To keep it for subscribers, set **Who can use it** to `SUBSCRIPTOR`.',
        ],
      },
    },
  },
  {
    id: 'reward-alert',
    group: 'overlay',
    topics: ['overlay', 'events'],
    content: {
      es: {
        title: 'Una recompensa que pone la pregunta en pantalla',
        summary: 'Quien canjea “Pregunta al streamer” escribe su pregunta: suena, aparece en pantalla y se lee en voz alta.',
        steps: [
          { kind: 'event', key: 'Pregunta al streamer', reward: true, action: '❓ {DATA.user_name} preguntó: {DATA.user_input}' },
          {
            kind: 'overlay',
            trigger: { reward: 'Pregunta al streamer' },
            elements: [
              { type: 'media', file: 'pregunta.mp3', duration: 2 },
              { type: 'text', text: '❓ {DATA.user_name}: {DATA.user_input}', style: 'box', size: 48, delay: 1, duration: 15, tts: true },
            ],
          },
        ],
        conversation: [
          { kind: 'event', type: 'channel.channel_points_custom_reward_redemption.add', data: { user_id: '222', user_login: 'beto', user_name: 'Beto', user_input: '¿Qué juego sigue?', reward: { id: 'r2', title: 'Pregunta al streamer', cost: 500 } }, replies: ['❓ Beto preguntó: ¿Qué juego sigue?'], overlay: 'el sonido y «❓ Beto: ¿Qué juego sigue?», leído en voz alta' },
        ],
        notes: [
          'Primero crea la recompensa en **Eventos → Nueva recompensa**, con el mismo título que tiene en Twitch: así aparece en la lista de disparadores del overlay.',
          'En Twitch, la recompensa tiene que pedir un texto para que `{DATA.user_input}` traiga la pregunta.',
          'Cada canje dispara también `onpowerup` y `onpowerupclaim`: si les configuraste una alerta, se ven las dos.',
        ],
      },
      en: {
        title: 'A reward that puts the question on screen',
        summary: 'Whoever redeems “Ask the streamer” types a question: it plays a sound, shows on screen, and is read aloud.',
        steps: [
          { kind: 'event', key: 'Ask the streamer', reward: true, action: '❓ {DATA.user_name} asked: {DATA.user_input}' },
          {
            kind: 'overlay',
            trigger: { reward: 'Ask the streamer' },
            elements: [
              { type: 'media', file: 'question.mp3', duration: 2 },
              { type: 'text', text: '❓ {DATA.user_name}: {DATA.user_input}', style: 'box', size: 48, delay: 1, duration: 15, tts: true },
            ],
          },
        ],
        conversation: [
          { kind: 'event', type: 'channel.channel_points_custom_reward_redemption.add', data: { user_id: '222', user_login: 'beto', user_name: 'Beto', user_input: 'What game is next?', reward: { id: 'r2', title: 'Ask the streamer', cost: 500 } }, replies: ['❓ Beto asked: What game is next?'], overlay: 'the sound and “❓ Beto: What game is next?”, read aloud' },
        ],
        notes: [
          'First create the reward in **Events → New reward**, with the same title it has on Twitch: that puts it in the overlay\'s trigger list.',
          'On Twitch, the reward must ask for a text so that `{DATA.user_input}` brings the question.',
          'Every redemption also fires `onpowerup` and `onpowerupclaim`: if you set an alert for them, both show.',
        ],
      },
    },
  },
  {
    id: 'clip-overlay',
    group: 'overlay',
    topics: ['overlay', 'requests'],
    online: true,
    api: [
      { method: 'POST', url: 'https://api.twitch.tv/helix/clips', status: 202, json: { data: [{ id: 'AwkwardHelplessSalamanderSwiftRage', edit_url: 'https://clips.twitch.tv/AwkwardHelplessSalamanderSwiftRage/edit' }] } },
    ],
    content: {
      es: {
        title: 'El clip recién creado, en pantalla',
        summary: '!clip crea un clip y el overlay lo reproduce cuando Twitch termina de procesarlo.',
        steps: [
          ...presetSteps('es', ['clip']),
          {
            kind: 'overlay',
            trigger: { command: 'clip' },
            cooldown: 60,
            elements: [
              { type: 'iframe', url: 'https://rungebot.app/clipviewer/?vol=0.0&clip={ENDPOINT_RESPONSE.data.0.id}&fullwidth&dur=35', delay: 30, duration: 35 },
            ],
          },
        ],
        conversation: [
          { kind: 'chat', user: 'subscriber', message: '!clip', replies: ['🎬⏳ Creando el clip: en 20 segundos les paso el link'], overlay: 'el clip, 30 segundos después, durante 35 segundos' },
          { kind: 'wait', seconds: 20, replies: ['🎬 Clip: https://clips.twitch.tv/AwkwardHelplessSalamanderSwiftRage'] },
        ],
        notes: [
          'El comando es el de la receta [Clip desde el chat](/docs/recipes/clip): el overlay usa la respuesta de su request.',
          'Twitch tarda unos segundos en procesar un clip nuevo: por eso la espera de 30 segundos. Si todavía no está, el [visor de clips](/docs/tools#clips) lo sigue esperando.',
          '`vol=0.0` lo silencia, porque es un clip de tu propio stream; `fullwidth` estira el marco a todo el ancho del elemento, y `dur=35` hace que se despida antes de que termine el elemento.',
          'La espera de 60 segundos evita que varios clips seguidos se pisen en pantalla.',
        ],
      },
      en: {
        title: 'The new clip, on screen',
        summary: '!clip creates a clip and the overlay plays it once Twitch has processed it.',
        steps: [
          ...presetSteps('en', ['clip']),
          {
            kind: 'overlay',
            trigger: { command: 'clip' },
            cooldown: 60,
            elements: [
              { type: 'iframe', url: 'https://rungebot.app/clipviewer/?vol=0.0&clip={ENDPOINT_RESPONSE.data.0.id}&fullwidth&dur=35', delay: 30, duration: 35 },
            ],
          },
        ],
        conversation: [
          { kind: 'chat', user: 'subscriber', message: '!clip', replies: ['🎬⏳ Making the clip: the link is coming in 20 seconds'], overlay: 'the clip, 30 seconds later, for 35 seconds' },
          { kind: 'wait', seconds: 20, replies: ['🎬 Clip: https://clips.twitch.tv/AwkwardHelplessSalamanderSwiftRage'] },
        ],
        notes: [
          'The command is the one of the recipe [Clip from the chat](/docs/recipes/clip): the overlay uses the answer of its request.',
          'Twitch takes a few seconds to process a new clip: hence the 30-second delay. If it is not ready yet, the [clip viewer](/docs/tools#clips) keeps waiting for it.',
          '`vol=0.0` mutes it, because it is a clip of your own stream; `fullwidth` stretches the frame to the full width of the element, and `dur=35` makes it leave before the element ends.',
          'The 60-second wait keeps several clips in a row from overlapping on screen.',
        ],
      },
    },
  },
];

export const findRecipe = (id: string): Recipe | undefined => RECIPES.find((recipe) => recipe.id === id);
