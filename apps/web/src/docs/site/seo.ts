import type { DocsLanguage, DocsPageId } from '../model';

/*
 * What search engines show of each page of the public guide: its <title> (before " · RungeBot") and its meta
 * description. The page's own title ("Lists") is short because the menu around it says the rest; a result of a
 * search has no menu, so these name Twitch and what the page solves, in the words people search with.
 * tests/web/docsSite.test.tsx checks that no page is missing, repeated, or too long to show whole.
 */

export interface PageSeo {
  title: string;
  description: string;
}

export const PAGES_SEO: Record<DocsLanguage, Record<DocsPageId, PageSeo>> = {
  en: {
    start: { title: 'How to set up a Twitch bot: getting started', description: 'Learn what RungeBot does in your Twitch chat and how commands, events, timers, lists, and alerts fit together. Free, with examples to copy.' },
    channel: { title: 'Connect your Twitch channel and your bot account', description: 'Log in with Twitch, choose the account your bot uses (with any name you want), start it, and set up your channel step by step.' },
    commands: { title: 'How to make custom commands for Twitch', description: 'Create Twitch chat commands with arguments, aliases, cooldowns, and permissions for mods, VIPs, and subscribers. With examples ready to copy.' },
    variables: { title: 'Twitch command variables: user, channel, and more', description: 'Every variable you can use in a Twitch command: who typed it, the channel, the stream, event data, lists, and your own secret values.' },
    functions: { title: 'Twitch command functions: random, if, and math', description: 'Pick random answers, add conditions, do math, and work with texts and lists inside your Twitch commands. With an example of each function.' },
    subcommands: { title: 'Subcommands: reuse parts of your Twitch commands', description: 'Split long Twitch commands into parts that other commands, events, and timers reuse, and call the built-in commands from your own.' },
    requests: { title: 'Call any API from a Twitch chat command', description: 'Make a Twitch command that asks an API, Twitch\'s or any other, and answers in chat with the result. Headers, body, and errors explained.' },
    defaults: { title: 'Default values for Twitch command arguments', description: 'Choose what a Twitch command uses when a viewer types it without arguments, and set short names for long values.' },
    lists: { title: 'Queues, counters, and rankings for Twitch chat', description: 'Keep viewer queues, giveaway entries, death counters, quotes, and rankings in lists your Twitch commands read and change.' },
    reactions: { title: 'Make your Twitch bot answer words in chat', description: 'Your Twitch bot greets or answers on its own when a viewer writes a word or phrase, without a command. With a wait so it never floods the chat.' },
    events: { title: 'React to Twitch follows, subs, bits, and raids', description: 'Thank every follow, sub, gift, cheer, raid, and channel point reward automatically in your Twitch chat, with the data Twitch sends.' },
    timers: { title: 'Twitch chat timers: automatic messages', description: 'Repeat messages in your Twitch chat every few minutes while you are live: your social links, your schedule, or rotating tips.' },
    overlay: { title: 'Twitch alerts for OBS with text to speech', description: 'Add free Twitch alerts to OBS with one browser source: images, video, sound, text, and text to speech for events, rewards, and commands.' },
    ai: { title: 'AI bot for Twitch chat: free setup with Groq', description: 'Add AI to your Twitch chat and ask it to build commands and alerts for you. Set it up with Groq\'s free plan, OpenAI, or a local model.' },
    builtins: { title: 'Built-in Twitch bot commands for mods', description: 'The commands RungeBot brings to your Twitch chat: show help, and add, edit, or remove commands, timers, and lists without the panel.' },
    tools: { title: 'Twitch clip viewer for OBS alerts', description: 'Show a random, newest, or exact Twitch clip on stream in an animated frame with your message. Free, no account needed, made for raids and alerts.' },
    recipes: { title: 'Twitch command examples and alerts to copy', description: 'Ready-made Twitch commands, alerts, queues, counters, and timers. Each recipe shows what to create and how the bot answers in chat.' },
    help: { title: 'Help and community for your Twitch bot', description: 'Ask questions about RungeBot on Discord, report a bug on GitHub, or share an idea for the free Twitch bot.' },
  },
  es: {
    start: { title: 'Cómo configurar un bot de Twitch: primeros pasos', description: 'Qué hace RungeBot en tu chat de Twitch y cómo se combinan comandos, eventos, timers, listas y alertas. Gratis y con ejemplos para copiar.' },
    channel: { title: 'Conecta tu canal de Twitch y la cuenta del bot', description: 'Entra con Twitch, elige la cuenta que usa tu bot (con el nombre que quieras), ponlo a correr y configura tu canal paso a paso.' },
    commands: { title: 'Cómo crear comandos para Twitch', description: 'Crea comandos para el chat de Twitch con argumentos, alias, cooldown y permisos para mods, VIPs y suscriptores. Con ejemplos para copiar.' },
    variables: { title: 'Variables para comandos de Twitch', description: 'Todas las variables que puedes usar en un comando de Twitch: quién lo escribió, el canal, el stream, los eventos, las listas y tus secretos.' },
    functions: { title: 'Funciones para comandos de Twitch: azar y más', description: 'Respuestas al azar, condiciones, cuentas, textos y listas dentro de tus comandos de Twitch. Con un ejemplo de cada función.' },
    subcommands: { title: 'Subcomandos: reutiliza partes de tus comandos', description: 'Divide los comandos largos de Twitch en partes que usan otros comandos, eventos y timers, y llama a los comandos integrados desde los tuyos.' },
    requests: { title: 'Conecta un comando de Twitch con cualquier API', description: 'Arma un comando de Twitch que consulta una API, la de Twitch o cualquier otra, y responde en el chat. Con headers, body y errores explicados.' },
    defaults: { title: 'Valores por defecto en comandos de Twitch', description: 'Elige qué usa un comando de Twitch cuando alguien lo escribe sin argumentos, y crea nombres cortos para valores largos.' },
    lists: { title: 'Colas, contadores y rankings para Twitch', description: 'Guarda colas de viewers, participantes de sorteos, contadores de muertes, frases y rankings en listas que tus comandos de Twitch leen y cambian.' },
    reactions: { title: 'Haz que tu bot de Twitch responda a palabras', description: 'Tu bot de Twitch saluda o contesta solo cuando alguien escribe una palabra o frase, sin comandos y con una espera para no llenar el chat.' },
    events: { title: 'Reacciona a follows, subs, bits y raids de Twitch', description: 'Agradece cada follow, sub, regalo, bits, raid y recompensa de puntos en tu chat de Twitch, de forma automática y con los datos del evento.' },
    timers: { title: 'Timers de Twitch: mensajes automáticos en el chat', description: 'Repite mensajes en tu chat de Twitch cada tantos minutos mientras estás en vivo: tus redes, tus horarios o consejos que rotan.' },
    overlay: { title: 'Alertas de Twitch para OBS con texto a voz', description: 'Agrega alertas de Twitch gratis a OBS con una sola fuente de navegador: imágenes, video, sonido, texto y voz para eventos, puntos y comandos.' },
    ai: { title: 'Bot con IA para Twitch: configúralo gratis con Groq', description: 'Suma IA a tu chat de Twitch y pídele que arme tus comandos y alertas. Configúrala con el plan gratuito de Groq, OpenAI o un modelo local.' },
    builtins: { title: 'Comandos del bot de Twitch para moderadores', description: 'Los comandos que RungeBot trae listos para tu chat de Twitch: muestra ayuda y agrega, edita o borra comandos, timers y listas sin el panel.' },
    tools: { title: 'Visor de clips de Twitch para OBS', description: 'Muestra en tu stream un clip de Twitch al azar, el último o uno exacto, con un marco animado y tu mensaje. Gratis, sin cuenta, para raids y alertas.' },
    recipes: { title: 'Ejemplos de comandos y alertas para Twitch', description: 'Comandos, alertas, colas, contadores y timers de Twitch listos para copiar. Cada receta muestra qué crear y cómo responde el bot.' },
    help: { title: 'Ayuda y comunidad para tu bot de Twitch', description: 'Haz preguntas sobre RungeBot en Discord, reporta un error en GitHub o comparte una idea para el bot de Twitch gratuito.' },
  },
};

/** By recipe ID. */
export const RECIPES_SEO: Record<DocsLanguage, Record<string, PageSeo>> = {
  en: {
    'groq-chat-ai': { title: 'Twitch chat bot with free AI using Groq', description: 'Connect Groq to your Twitch bot and it answers with AI when a viewer mentions it. The exact settings to copy, and a sample chat.' },
    greeting: { title: 'Twitch greeting command: say hi by name', description: 'The simplest Twitch command: a greeting with the name of whoever types it and two aliases. Copy it and make it yours.' },
    'chat-greeting': { title: 'Twitch bot that greets viewers automatically', description: 'Your Twitch bot welcomes viewers by name when they say hi in chat, without any command. Copy the phrases and the message.' },
    'gg-reaction': { title: 'Twitch bot reaction to GG with a screen alert', description: 'When your chat says GG, the bot celebrates in Twitch chat and shows an alert on your stream, at most once a minute. Ready to copy.' },
    dice: { title: 'Twitch dice command with any number of sides', description: 'A Twitch command that rolls a die: viewers choose how many sides, and it uses a default when they type nothing. Ready to copy.' },
    'marry-kill': { title: 'Twitch marry, kill, fling command for your chat', description: 'A Twitch chat game that picks three different people of those in your chat: who you marry, who you kill, and who you have a fling with. Ready to copy.' },
    shoutout: { title: 'Twitch shoutout command for mods', description: 'A Twitch shoutout command only moderators can use to recommend another channel to your chat. Copy it into your bot.' },
    'death-counter': { title: 'Twitch death counter command for your chat', description: 'Add a death counter to your Twitch chat: moderators increase it and any viewer can check it. Free, with every step ready to copy.' },
    'viewer-queue': { title: 'Twitch viewer queue: commands to play with chat', description: 'A queue to play with your Twitch viewers: they join and see the queue, and moderators call the next one or close it.' },
    tournament: { title: 'Twitch tournament ranking with chat commands', description: 'Keep score of a tournament in your Twitch chat: add points to each player and show a sorted top with one command.' },
    'game-suggestions': { title: 'Twitch game suggestions command', description: 'Let your Twitch viewers suggest a game each, show the whole list in chat, and let moderators clear it when you are done.' },
    quotes: { title: 'Twitch quote command: save stream quotes', description: 'Moderators save the memorable lines of your Twitch stream, and any viewer can see them in chat with a command.' },
    'stream-checkin': { title: 'Twitch check-in command with attendance ranking', description: 'Viewers type !checkin once per stream. Your Twitch bot counts how many streams each one came to and ranks them.' },
    thanks: { title: 'Twitch thank you messages for follows and subs', description: 'Automatic Twitch chat messages that thank follows, subs, gifted subs, bits, and raids, with the name of each one. Ready to copy.' },
    rewards: { title: 'Twitch channel point rewards with bot actions', description: 'Make your Twitch bot react to channel point rewards: one action per reward, with the text the viewer typed, and one for the rest.' },
    'rotating-tips': { title: 'Twitch timer with rotating chat messages', description: 'A Twitch timer that says one of several messages every 20 minutes while you are live, taken from a list you can edit.' },
    countdown: { title: 'Twitch countdown command for your chat', description: 'A Twitch command that counts down in chat, sending each message a few seconds after the last one. Ready to copy.' },
    'joke-api': { title: 'Twitch joke command using a free API', description: 'A Twitch command that asks a public API for a joke and tells it in chat. A first example of commands with API requests.' },
    'quote-api-key': { title: 'Use an API key safely in a Twitch command', description: 'Call an API that needs a key from a Twitch command: save the key as an encrypted variable and send it in a header.' },
    'stream-info': { title: 'Change your Twitch title and game from chat', description: 'Two Twitch commands for moderators that change the stream title and the category from the chat, without opening the dashboard.' },
    clip: { title: 'Twitch clip command: create clips from chat', description: 'A command that creates a Twitch clip from the chat with your bot\'s account, only while the stream is live. Ready to copy.' },
    'temporary-vip': { title: 'Temporary VIP with Twitch channel points', description: 'A Twitch channel point reward that gives VIP for a week and removes it by itself after 7 days. Every step to copy.' },
    'follow-alert': { title: 'Free Twitch follow alert for OBS: GIF and sound', description: 'Show a GIF with a sound and the name of each new Twitch follower in OBS. A free follow alert, with every setting to copy.' },
    'sub-alert': { title: 'Free Twitch sub and gifted sub alerts for OBS', description: 'Play a video for each Twitch subscription and a GIF for gifted subs in OBS, with TikTok-style text. All the settings to copy.' },
    'raid-alert': { title: 'Twitch raid alert for OBS with text to speech', description: 'An OBS alert for Twitch raids: an image and a banner with who arrived and how many viewers they brought, read aloud.' },
    'bits-tts': { title: 'Twitch bits alert with text to speech for OBS', description: 'Play a sound, then show the message of each Twitch cheer on screen and read it aloud, without one covering the other.' },
    'tts-command': { title: 'Twitch TTS command: read chat aloud with !tts', description: 'A free !tts command that reads viewers\' Twitch messages aloud on your stream through OBS, without showing them on screen.' },
    'reward-alert': { title: 'Show a Twitch channel point message in OBS', description: 'A Twitch channel point reward where viewers ask you something: the question plays a sound, shows in OBS, and is read aloud.' },
    'clip-overlay': { title: 'Play new Twitch clips on stream with !clip', description: 'The !clip command creates a Twitch clip, and your OBS overlay plays it on screen once Twitch has processed it.' },
  },
  es: {
    'groq-chat-ai': { title: 'Bot de Twitch con IA gratis usando Groq', description: 'Conecta Groq a tu bot de Twitch y responde con IA cuando alguien lo menciona. Con la configuración exacta para copiar y un chat de ejemplo.' },
    greeting: { title: 'Comando de saludo para Twitch, con el nombre', description: 'El comando de Twitch más simple: un saludo con el nombre de quien lo escribe y dos alias. Cópialo y hazlo tuyo.' },
    'chat-greeting': { title: 'Bot de Twitch que saluda solo a los viewers', description: 'Tu bot de Twitch da la bienvenida por su nombre a quien dice hola en el chat, sin ningún comando. Copia las frases y el mensaje.' },
    'gg-reaction': { title: 'Reacción del bot de Twitch al GG, con alerta', description: 'Cuando tu chat dice GG, el bot festeja en el chat de Twitch y muestra una alerta en el stream, como mucho una vez por minuto. Lista para copiar.' },
    dice: { title: 'Comando de dado para Twitch, con caras a elección', description: 'Un comando de Twitch que tira un dado: cada uno elige cuántas caras tiene, y usa un valor por defecto si no escribe nada. Listo para copiar.' },
    'marry-kill': { title: 'Comando me caso, mato y aventura para Twitch', description: 'Un juego para el chat de Twitch que elige a tres personas distintas de tu chat: con quién te casas, a quién matas y con quién tienes una aventura.' },
    shoutout: { title: 'Comando de shoutout para Twitch, solo para mods', description: 'Un comando de shoutout para Twitch que solo usan los moderadores para recomendar otro canal en tu chat. Cópialo en tu bot.' },
    'death-counter': { title: 'Contador de muertes para Twitch: comando gratis', description: 'Suma un contador de muertes a tu chat de Twitch: los moderadores lo aumentan y cualquiera lo consulta. Gratis y con cada paso para copiar.' },
    'viewer-queue': { title: 'Cola de viewers para Twitch: juega con tu chat', description: 'Una cola para jugar con tus viewers de Twitch: se anotan y ven la cola, y los moderadores llaman al siguiente o la cierran.' },
    tournament: { title: 'Ranking de torneo para Twitch, desde el chat', description: 'Lleva los puntos de un torneo en tu chat de Twitch: súmale puntos a cada jugador y muestra el top ordenado con un comando.' },
    'game-suggestions': { title: 'Comando para sugerir juegos en Twitch', description: 'Cada viewer de tu canal de Twitch sugiere un juego, todos ven la lista en el chat y los moderadores la limpian al terminar.' },
    quotes: { title: 'Comando de frases para Twitch: guarda momentos', description: 'Los moderadores guardan las frases memorables de tu stream de Twitch y cualquiera las puede ver en el chat con un comando.' },
    'stream-checkin': { title: 'Check-in en Twitch con ranking de asistencia', description: 'Tus viewers escriben !checkin una vez por stream. El bot de Twitch cuenta a cuántos streams vino cada uno y arma el ranking.' },
    thanks: { title: 'Mensajes automáticos para follows y subs de Twitch', description: 'Mensajes automáticos en el chat de Twitch que agradecen follows, subs, subs regaladas, bits y raids, con el nombre de cada uno. Para copiar.' },
    rewards: { title: 'Recompensas de puntos de Twitch con tu bot', description: 'Haz que tu bot reaccione a los puntos de canal de Twitch: una acción por recompensa, con el texto de quien canjea, y otra para el resto.' },
    'rotating-tips': { title: 'Timer de Twitch con mensajes que rotan', description: 'Un timer de Twitch que dice uno de varios mensajes cada 20 minutos mientras estás en vivo, tomado de una lista que puedes editar.' },
    countdown: { title: 'Cuenta regresiva para el chat de Twitch', description: 'Un comando de Twitch que hace una cuenta regresiva en el chat y manda cada mensaje unos segundos después del anterior. Listo para copiar.' },
    'joke-api': { title: 'Comando de chistes para Twitch con una API gratis', description: 'Un comando de Twitch que le pide un chiste a una API pública y lo cuenta en el chat. Un primer ejemplo de comandos con APIs.' },
    'quote-api-key': { title: 'Usa una API key en un comando de Twitch', description: 'Llama desde un comando de Twitch a una API que pide clave: guárdala cifrada como variable del canal y mándala en un header.' },
    'stream-info': { title: 'Cambia el título y el juego de Twitch desde el chat', description: 'Dos comandos de Twitch para moderadores que cambian el título y la categoría del stream desde el chat, sin abrir el panel de Twitch.' },
    clip: { title: 'Comando de clip para Twitch, desde el chat', description: 'Un comando que crea un clip de Twitch desde el chat con la cuenta de tu bot, solo mientras el stream está en vivo. Listo para copiar.' },
    'temporary-vip': { title: 'VIP temporal con puntos de canal de Twitch', description: 'Una recompensa de puntos de Twitch que da VIP por una semana y lo quita sola a los 7 días. Con cada paso para copiar.' },
    'follow-alert': { title: 'Alerta de follow gratis para Twitch y OBS', description: 'Muestra en OBS un GIF con sonido y el nombre de cada nuevo seguidor de Twitch. Una alerta de follow gratis, con todo para copiar.' },
    'sub-alert': { title: 'Alertas de sub y subs regaladas para Twitch', description: 'Muestra en OBS un video por cada suscripción de Twitch y un GIF por las subs regaladas, con texto al estilo TikTok. Todo para copiar.' },
    'raid-alert': { title: 'Alerta de raid para Twitch y OBS, con voz', description: 'Una alerta de OBS para los raids de Twitch: una imagen y un cartel con quién llegó y con cuántas personas, leído en voz alta.' },
    'bits-tts': { title: 'Alerta de bits de Twitch con texto a voz', description: 'Suena un efecto y enseguida el mensaje de los bits de Twitch aparece en OBS y se lee en voz alta, sin que se pisen.' },
    'tts-command': { title: 'Comando !tts para Twitch: lee el chat en voz alta', description: 'Un comando !tts gratis que lee en voz alta los mensajes de tus viewers de Twitch a través de OBS, sin mostrarlos en pantalla.' },
    'reward-alert': { title: 'Mensajes de puntos de canal de Twitch en OBS', description: 'Una recompensa de puntos de Twitch para hacerte preguntas: la pregunta suena, aparece en OBS y se lee en voz alta.' },
    'clip-overlay': { title: 'Muestra los clips de Twitch en pantalla con !clip', description: 'El comando !clip crea un clip de Twitch y tu overlay de OBS lo reproduce en pantalla cuando Twitch termina de procesarlo.' },
  },
};
