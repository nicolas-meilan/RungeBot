import { ABOUT } from '@panel/about';
import { MICROSOFT_STORE_URL } from '../links';
import type { Messages } from './types';

export const es: Messages = {
  meta: {
    title: 'Bot de Twitch gratis: comandos, alertas para OBS e IA · RungeBot',
    description: 'Bot de Twitch gratis con comandos, alertas con voz para OBS, música y sorteos épicos donde tu chat pelea. Su IA responde en el chat y te arma los comandos.',
    imageAlt: 'RungeBot: tu chat de Twitch, en piloto automático',
  },
  header: {
    home: 'Inicio de RungeBot',
    language: 'Idioma',
    github: 'RungeBot en GitHub',
    discord: 'RungeBot en Discord',
    sections: 'Secciones',
    menu: 'Menú',
  },
  footer: {
    license: 'Licencia',
    contact: 'Contacto',
    privacy: 'Privacidad',
    terms: 'Términos',
    notAffiliated: 'RungeBot no está afiliado a Twitch ni respaldado por Twitch.',
    madeIn: 'Hecho en Argentina para streamers de todos lados.',
    comparisons: 'Comparativas',
  },
  home: {
    nav: {
      features: 'Funciones',
      recipes: 'Recetas',
      compare: 'Comparar',
      data: 'Tus datos',
      faq: 'Preguntas',
      donate: 'Donar',
      download: 'Descargar',
      guide: 'Guía',
    },
    soon: 'Próximamente',
    soonShort: 'muy pronto',
    available: 'disponible',
    download: {
      macLabel: 'Descargar para macOS',
      linuxLabel: 'Descargar para Linux',
      version: 'Versión {version} · {date}',
      portable: 'Portable',
      appImage: 'AppImage (otras distribuciones)',
      linuxRequirements: 'Ubuntu / Debian · .deb · 64 bits',
      all: 'Todas las descargas',
      unsupported: 'Todavía no hay versión para {system}: llega muy pronto.',
      mobile: 'RungeBot corre en una computadora: abre esta página en tu PC para descargarlo.',
      smartScreen: '¿Windows dice que protegió tu PC?',
      smartScreenLink: 'Qué hacer',
      storeRequirements: 'Microsoft Store · Windows 10 / 11 · 64 bits',
      installer: 'Instalador (.exe)',
    },
    hero: {
      kicker: 'Tu chat de Twitch, en piloto automático',
      title: 'Bot de Twitch gratis: comandos, alertas para OBS',
      titleShine: 'e IA.',
      lead: 'Comandos, alertas con voz para OBS, música y sorteos épicos donde tu chat pelea contra una calamidad, en una sola app. Pídele un comando a su IA y te lo arma. Corre en tu propia computadora: gratis, privado y listo en minutos.',
      download: 'Descargar para Windows',
      requirements: 'Windows 10 / 11 · 64 bits',
      web: 'Panel web',
      guide: 'Lee la guía',
      stageLabel: 'El panel de RungeBot, el chat del stream con el bot respondiendo y una alerta en el overlay de OBS',
      panelMenu: ['Inicio', 'Comandos', 'Reacciones', 'Eventos', 'Timers', 'Listas', 'Alertas', 'Música', 'Sorteos', 'Inteligencia Artificial', 'Configuración'],
      running: 'Bot corriendo en #streamer',
      stream: 'Tu stream',
      live: 'EN VIVO',
      chat: 'Chat del stream',
      followAlert: '💜 ¡Gracias por el follow, {DATA.user_name}! ✨ ¡Qué bueno verte por aquí! 🎮',
    },
    features: {
      title: 'Todo lo que tu stream necesita, en una app',
      lead: 'Sin suscripciones, sin código. Lo editas todo desde un panel pensado para streamers y sus mods.',
      commands: {
        title: 'Comandos que hacen más que responder',
        text: 'Arma respuestas con variables, elecciones al azar, condiciones y llamadas a cualquier API. Cooldowns, comandos solo para mods y alias, a un click.',
        ticks: ['Plantillas con {USER.displayName}, {random}, {if} y listas', 'Llama APIs externas y usa la respuesta en el chat'],
      },
      events: {
        title: 'Cada follow, sub y raid se nota',
        text: 'Reacciona a follows, suscripciones, bits, raids y recompensas de puntos con mensajes, alertas en el overlay y texto a voz.',
        ticks: ['Eventos de Twitch y canjes de puntos del canal', 'Timers que solo corren mientras estás en vivo'],
        follow: 'empezó a seguirte',
        sub: 'se suscribió hace 6 meses',
        raid: 'hizo raid con 42 viewers',
      },
      botName: {
        title: 'Tu bot, con el nombre que quieras',
        text: 'El bot es una cuenta de Twitch que tú eliges: puede llevar el nombre de tu canal, el de tu comunidad o ser tu propia cuenta. Sin pagar extra y sin quedar atado a un nombre fijo.',
        ticks: ['Cualquier cuenta de Twitch que vincules: una segunda cuenta o la tuya', 'Con su foto y su color: en el chat se ve tu marca, no la nuestra'],
        weather: '21° en Buenos Aires, @sofi.exe',
        join: 'súmame a la cola',
        joined: 'Listo, @MateoGG, eres el número 4',
        caption: 'Misma app, mismos comandos: solo cambia la cuenta que vinculas.',
      },
      lists: {
        title: 'Colas, contadores y rankings, sin planillas',
        text: 'Las listas guardan quién juega después contigo, cuántas veces moriste, el ranking de un torneo o lo que necesites. Tus comandos las leen y las cambian.',
        playing: 'jugando',
      },
      giveaways: {
        title: 'Sorteos épicos: tu chat pelea y el último en pie gana',
        text: 'Tus espectadores se anotan con un comando y aparecen en tu stream con su avatar de Twitch, todos contra una calamidad. Van cayendo hasta que queda uno: el ganador. Se sortea al azar, con la misma probabilidad para todos.',
        ticks: ['Un dragón, un kraken, una nave: elige la pelea y pruébala antes', 'Grito final: el último en pie escribe en el chat para ganar; si no está, gana la calamidad', 'Sale por la misma fuente de OBS que tus alertas, sin armar nada'],
        guide: 'Cómo hacer un sorteo épico',
        page: 'Sorteos',
        prizeLabel: '¿Qué sorteas?',
        prize: 'Teclado mecánico',
        commandLabel: 'Comando para participar',
        command: '!participar',
        cry: 'Grito final',
        cryHint: 'El último en pie escribe en el chat para dar el golpe final. Si no escribe, gana la calamidad.',
        open: 'Abrir la inscripción',
        opened: '🎁 ¡Sorteo de Teclado mecánico! Escribe !participar para participar.',
        fight: '⚔️ ¡Empieza la pelea! El último en pie gana.',
      },
      music: {
        title: 'Tu chat elige la música',
        text: 'Tus espectadores piden canciones de YouTube con !sr y suenan en el mismo overlay que ya tienes en OBS. Tú eliges dónde va el video, y tú o tus mods saltan, pausan o cambian el volumen. Su audio puede ir en una pista aparte, para dejarlo fuera de tu VOD.',
        ticks: ['Los mismos comandos que Nightbot: !songs, !sr y !currentsong', 'Importa tu playlist de YouTube y suena sola entre pedidos', 'Límites por persona y por duración de la canción'],
        ask: '!sr youtu.be/…',
        page: 'Música',
        fromPlaylist: 'de tu lista',
        requestedBy: 'la pidió {name}',
        queueTitle: 'En cola',
        playlistTitle: 'Tu lista, si nadie pide',
        videoHere: 'El video va aquí',
        playlist: ['Noche de verano', 'Camino al sur', 'Luces de neón'],
        requests: ['Fuego lento', 'Sin apuro', 'Vinilo azul', 'Tarde de lluvia'],
      },
      overlay: {
        title: 'Alertas con voz, directo a OBS',
        text: 'Diseña tu overlay con imágenes, videos, texto enriquecido y texto a voz, y pega una sola URL en OBS como fuente de navegador. Pruébalo desde el panel antes de salir en vivo.',
        subAlert: '⭐ ¡Gracias por suscribirte, {DATA.user_name}! 💜 ¡Eres increíble! 🎉',
      },
      aiHelper: {
        title: 'Pide un comando y la IA te lo arma',
        text: 'Escribe lo que quieres con tus palabras y el asistente del panel crea el comando, la alerta, el timer o la lista. Sin aprender plantillas y sin código.',
        ticks: ['Comprueba que lo que escribió funcione antes de guardarlo', 'Te pregunta antes de reemplazar o borrar algo', 'Gratis con el plan gratuito de Groq o un modelo en tu computadora'],
        guide: 'Cómo conectar la IA',
        ask: 'Crea un comando !dado que tire un número del 1 al 6',
        done: 'Listo: !dado ya funciona en tu chat.',
        askAlert: 'Cuando me hagan un raid, agradece en el chat y muestra un texto en OBS',
        doneAlert: 'Listo: el mensaje del raid y su alerta en OBS están activos.',
      },
      ai: {
        title: 'Tu propia IA en el chat',
        text: 'Conecta servicios como Groq, la API de OpenAI para modelos de ChatGPT, Together AI o Cerebras; también puedes usar modelos locales con LM Studio, Ollama o vLLM. Menciona al bot y responde en el chat, o ejecuta el comando adecuado por ti.',
        guide: 'Configúrala gratis con Groq',
        ticks: ['Elige el proveedor, el modelo y cuántos mensajes recuerda', 'Usa servicios en la nube o conecta un modelo que corre en tu computadora', 'Elige qué la activa: una mención al bot o tu propio disparador'],
        connected: 'Conectada',
        url: 'URL del servidor',
        apiKey: 'API key',
        model: 'Modelo',
      },
    },
    compare: {
      kicker: '¿Por qué RungeBot?',
      title: 'Tu bot, tus alertas, tus sorteos y tu IA, en una sola app',
      lead: 'Comandos, alertas, sorteos épicos e IA en un solo panel, sin vueltas. Gratis y sin suscripciones.',
      caption: 'RungeBot comparado con bots de chat en la nube como Nightbot, Moobot y Fossabot, y con apps de alertas como StreamElements y Streamlabs',
      columns: { feature: 'Función', us: 'RungeBot', bots: 'Bots de chat en la nube', alerts: 'Apps de alertas' },
      support: { yes: 'Sí', no: 'No', limited: 'Limitado' },
      rows: [
        { label: 'Tu propia', highlight: 'inteligencia artificial, gratis', detail: 'Responde en tu chat y arma tus comandos y alertas. Sin costo con el plan gratuito de Groq o un modelo en tu computadora.', bots: 'no', alerts: 'limited' },
        { label: 'Sorteos épicos:', highlight: 'tu chat pelea en tu stream', detail: 'Cada espectador pelea con su avatar contra una calamidad, y el último en pie gana. Casi todos los demás también sortean, pero en ninguno encontramos una pelea así.', bots: 'no', alerts: 'no' },
        { label: 'Comandos, timers y listas', bots: 'limited', alerts: 'limited' },
        { label: 'El bot con el nombre que quieras,', highlight: 'gratis', bots: 'no', alerts: 'no' },
        { label: 'Alertas en OBS por eventos y por', highlight: 'comandos', bots: 'no', alerts: 'limited' },
        { label: 'Tu canal entero en un archivo, para llevarlo a donde quieras', bots: 'limited', alerts: 'no' },
      ],
      note: 'Bots de chat en la nube: Nightbot, Moobot y Fossabot. Apps de alertas: StreamElements y Streamlabs (con Cloudbot). Comparación general a diciembre de 2026 de lo que incluye cada uno, sin complementos ni servicios externos: "Limitado" significa que solo algunos lo tienen, o solo en parte, y "No", que no lo encontramos o no es gratis. Cada nombre es de su dueño.',
      desktopBots: '¿Vienes de Streamer.bot, Firebot, Mix It Up o PhantomBot? También corren en tu propia computadora. RungeBot trae la IA ya en su panel, en español e inglés: pegas tu clave, pides un comando y te lo arma.',
      more: 'En detalle:',
      pages: {
        'nightbot-alternative': 'Alternativa a Nightbot en español',
        'streamelements-streamlabs-alternative': 'Alternativa a StreamElements y Streamlabs',
        'streamerbot-alternative': 'Alternativa a Streamer.bot, Firebot y Mix It Up',
        'best-twitch-bots': 'Mejores bots para Twitch',
      },
      download: 'Descárgalo gratis',
      guide: 'Mira cómo se arma un comando',
    },
    recipes: {
      title: 'Comandos y alertas para Twitch, listos para copiar',
      lead: 'Cada receta trae todos los pasos y muestra cómo responde el bot en el chat. Cópiala, cambia los textos y es tuya.',
      all: 'Ver todas las recetas',
      items: [
        { id: 'death-counter', tag: 'Contador', title: 'Contador de muertes', text: 'Los mods suman una y cualquiera consulta el total.' },
        { id: 'viewer-queue', tag: 'Cola', title: 'Cola de viewers', text: 'Se anotan para jugar contigo y los mods llaman al siguiente.' },
        { id: 'follow-alert', tag: 'OBS', title: 'Alerta de follow', text: 'Un GIF con sonido y el nombre de cada nuevo seguidor.' },
        { id: 'raid-alert', tag: 'OBS + voz', title: 'Alerta de raid', text: 'Quién llegó y con cuántas personas, leído en voz alta.' },
        { id: 'tts-command', tag: 'Voz', title: 'Comando !tts', text: 'Tu chat lo escribe y tu stream lo dice.' },
        { id: 'shoutout', tag: 'Mods', title: 'Shoutout', text: 'Recomienda otro canal con un solo comando.' },
        { id: 'rotating-tips', tag: 'Timer', title: 'Mensajes automáticos', text: 'Uno de tus consejos cada 20 minutos mientras estás en vivo.' },
        { id: 'groq-chat-ai', tag: 'IA', title: 'Chat con IA usando Groq', text: 'La configuración exacta para un bot que conversa con tus viewers.' },
      ],
    },
    upcoming: {
      kicker: 'En camino',
      title: 'RungeBot recién empieza',
      lead: 'Windows y Linux ya están disponibles. Esto es lo que se viene.',
      web: 'Panel web',
      webText: 'Tu bot en la nube: sigue funcionando con la computadora apagada y lo manejas desde cualquier navegador, en el celular o en la notebook de tu mod. El mismo panel, sin instalar nada.',
      webBar: 'RungeBot · panel web',
      webPoints: ['Tu computadora, apagada', 'Edita desde el celular', 'Tus mods, desde donde sea'],
      mac: 'Versiones nativas para Mac con Apple Silicon e Intel.',
      star: 'Dale una estrella al repo y entérate primero',
    },
    data: {
      title: 'Tus datos, bajo tu control',
      lead: 'Los comandos, las alertas y los logins de Twitch de tu canal son tuyos, y quedan contigo.',
      points: [
        { lead: 'Todo queda en tu computadora.', text: 'Comandos, overlays, archivos y logins viven en la carpeta de la app. Nada de eso viaja a nuestros servidores: solo estadísticas anónimas, que puedes apagar.' },
        { lead: 'Logins cifrados.', text: 'Los tokens de Twitch se cifran con AES-256 y la clave la custodia tu sistema operativo.' },
        { lead: 'Backups automáticos.', text: 'Uno por día, se guardan los últimos siete, más un backup con un click y una clave de recuperación que puedes guardar.' },
        { lead: 'Llévalo a donde quieras.', text: 'Exporta todo tu canal a un archivo e impórtalo donde sea.' },
      ],
    },
    steps: {
      title: 'En vivo en tres pasos',
      items: [
        { title: 'Instala', text: 'Descarga RungeBot para Windows o Linux y ábrelo. Sin Node, sin terminal, sin archivos de configuración.' },
        { title: 'Entra con Twitch', text: 'Tu cuenta ya queda como bot, y con un clic activas comandos, agradecimientos y alertas.' },
        { title: 'Suma el overlay a OBS', text: 'Al terminar te damos el enlace: agrégalo como fuente de navegador. Listo.' },
      ],
    },
    faq: {
      kicker: 'Preguntas frecuentes',
      title: '¿Dudas?',
      titleShine: 'Las resolvemos.',
      lead: 'Lo que más nos preguntan antes de instalar RungeBot.',
      help: {
        title: '¿No encuentras tu respuesta?',
        text: 'La guía explica cada pantalla con ejemplos listos para copiar.',
        guide: 'Lee la guía',
        discord: 'Pregunta en Discord',
        ask: 'Reporta en GitHub',
      },
      items: [
        { id: 'faq-install', question: '¿Cómo lo instalo?', answer: MICROSOFT_STORE_URL
          ? `En Windows, desde la Microsoft Store: se instala con un clic y se actualiza solo. En Linux, abre el .deb si usas Ubuntu o Debian, o usa el AppImage en otras distribuciones. Todos los archivos también están en GitHub, con el checksum de cada uno; si bajas de ahí el instalador de Windows, que todavía no está firmado, Windows puede pedirte confirmarlo con "Más información" y "Ejecutar de todas formas".`
          : `En Windows, descarga el instalador y ábrelo; como todavía no está firmado, Windows puede pedirte confirmarlo con "Más información" y "Ejecutar de todas formas". En Linux, abre el .deb si usas Ubuntu o Debian, o usa el AppImage en otras distribuciones. El código está abierto en GitHub, y cada release lista el checksum de cada archivo.` },
        { question: '¿Es gratis?', answer: 'Sí. Es gratis para streamers, con la licencia PolyForm Noncommercial. Las donaciones ayudan a seguirlo.' },
        { question: '¿Es una alternativa a Nightbot, StreamElements o Streamlabs?', answer: 'Sí. Cubre lo que más usan los streamers: comandos, timers, sorteos épicos, alertas de follow, sub y raid en OBS, y texto a voz, en una sola app. También puede correr junto a Nightbot, Moobot, Fossabot, Wizebot o cualquier otro bot mientras pasas tus comandos. A diferencia de ellos, corre en tu computadora, así que tiene que estar encendida.' },
        { question: '¿La IA puede crear mis comandos?', answer: 'Sí. Conecta un proveedor de IA en el panel y escribe lo que quieres, por ejemplo "crea un comando !dado que tire un número del 1 al 6". Crea comandos, eventos, timers, listas y alertas, y te pregunta antes de reemplazar o borrar algo. Puede equivocarse: revisa lo que armó.' },
        { question: '¿Mi chat puede pedir música?', answer: 'Sí. Activa Música en el panel y tu chat pide canciones de YouTube con !sr y el nombre, o un enlace. Suenan en el overlay que ya tienes en OBS, y tú eliges dónde va el video. Si quieres, la música tiene su propia fuente en OBS, para que su audio vaya en otra pista.' },
        { question: '¿Cómo son los sorteos épicos?', answer: 'Escribes qué sorteas y eliges una pelea. Tu chat se anota con un comando, y cada persona pelea en tu overlay con su avatar de Twitch contra una calamidad, hasta que queda una: gana el sorteo. RungeBot lo sortea al azar cuando empieza la pelea, con la misma probabilidad para todos, y puedes pedirle a quien gana que escriba en el chat, para saber que está presente.' },
        { question: '¿Necesito saber programar?', answer: 'No. Todo se arma desde el panel: comandos, eventos, timers, listas, alertas y sorteos. Las variables como {USER.displayName} son opcionales, y la guía tiene ejemplos listos para copiar.' },
        { question: '¿Funciona con OBS?', answer: 'Sí. Copias la URL del overlay y la agregas como fuente de navegador en OBS, o en cualquier programa de streaming que acepte fuentes de navegador.' },
        { question: '¿El bot tiene que llamarse RungeBot?', answer: 'No. El bot es la cuenta de Twitch que vinculas: una cuenta nueva con el nombre que quieras, o tu propia cuenta. RungeBot es la app que la maneja; en tu chat se ve tu nombre, sin pagar nada.' },
        { question: '¿Puedo usarlo junto con otro bot?', answer: 'Sí. RungeBot es una cuenta más en tu chat, así que puede convivir con el bot que ya usas mientras pasas tus comandos.' },
        { question: '¿Tengo que dejar la computadora encendida?', answer: 'Con la app de escritorio, el bot corre mientras RungeBot está abierto; si cierras la ventana sigue en la bandeja, salvo que apagues "Seguir en segundo plano al cerrar" en Configuración. El panel web lo va a correr en la nube, así que no va a hacer falta.' },
        { question: '¿La IA cuesta dinero?', answer: 'RungeBot no cobra nada por la IA. Lo que puede tener costo es el proveedor que elijas: Groq tiene un plan gratuito con límites de uso, y los modelos locales no cobran por llamada, aunque usan los recursos de tu computadora. La API de OpenAI se paga por separado de la suscripción de ChatGPT. Revisa los precios y límites vigentes de cada proveedor.' },
      ],
    },
    cta: {
      title: '¿Listo para tu',
      titleShine: 'próximo stream?',
      text: 'Gratis, en español e inglés, listo en cinco minutos.',
    },
    donate: {
      title: 'RungeBot es gratis. Ayúdalo a seguir así',
      text: 'Sin publicidad y sin suscripciones: se hace en tiempo libre. Si le sirve a tu stream, invítale un café y ayudas a pagar las próximas funciones.',
      payPalText: 'Desde cualquier país.',
      payPalButton: 'Donar con PayPal',
      mercadoPagoText: 'Solo Argentina. Transfiere a este alias:',
      copy: 'Copiar',
      copied: 'Copiado',
    },
  },
  notFound: {
    title: 'Esta página no existe',
    text: 'La dirección puede haber cambiado o tener un error. Puedes seguir por aquí:',
  },
  privacy: {
    title: 'Política de privacidad',
    description: 'Qué guarda la app de RungeBot, qué manda y a quién, y qué junta este sitio.',
    updated: 'Última actualización: 26 de diciembre de 2026',
    intro: 'RungeBot es un bot de chat con overlay para OBS que corre en tu propia computadora. Esta página explica qué guarda la app de escritorio, con quién se conecta y qué junta este sitio. En corto: tus datos quedan en tu computadora. El proyecto RungeBot solo recibe estadísticas anónimas de uso y reportes de errores, que nunca incluyen tus cuentas de Twitch, tu chat ni tu configuración, y que puedes apagar.',
    sections: [
      {
        title: 'Qué guarda la app, en tu computadora',
        paragraphs: [
          'Todo vive en la carpeta de datos de la app (%APPDATA%\\RungeBot en Windows):',
        ],
        items: [
          'Tus cuentas de Twitch (la del canal y la del bot): ID, login y sus tokens de acceso. Los tokens van cifrados con AES-256-GCM, y la clave la protege tu sistema operativo.',
          'Lo que configuras: comandos, eventos, timers, listas, variables (también cifradas), el overlay y los archivos que le subes. Si activas los pedidos de música, también la cola, con quién pidió cada canción, tu playlist y tu clave de YouTube (cifrada). De tus sorteos: el premio, el ganador y cuánta gente participó en los últimos 50, y del último, quién participó (nombre, ID y avatar de Twitch).',
          'Las sesiones del panel, un archivo de log y un backup diario de la base (se guardan los últimos 7).',
        ],
      },
      {
        title: 'Lo que la app no hace',
        paragraphs: [
          'No guarda los mensajes del chat: los lee para responder comandos y los olvida. No tiene publicidad, y no vende ni comparte tus datos.',
        ],
      },
      {
        title: 'Estadísticas anónimas y errores',
        paragraphs: [
          'Para saber cuánta gente usa RungeBot, qué funciones usa y qué falla, la app manda estadísticas anónimas de uso y reportes de errores a PostHog (PostHog Cloud, en la Unión Europea), el servicio donde el proyecto los lee. No se manda nada hasta que una cuenta acepta estos términos en el panel, que te lo avisa, y lo puedes apagar cuando quieras. Lo que se manda:',
        ],
        items: [
          'Dos identificadores aleatorios, creados en tu computadora y sin relación con Twitch: uno de la instalación y uno de cada cuenta. Sirven para contar cuántas instalaciones y canales están activos, no para saber quién eres.',
          'La versión de la app, cómo corre (escritorio, web o servidor), el sistema operativo y su arquitectura, y el idioma del panel.',
          'Cantidades, una vez por día y por canal: cuántos comandos, eventos, timers, listas y elementos de overlay hay configurados; cuántos comandos se ejecutaron, eventos llegaron y alertas se mostraron ese día; si el canal estuvo en vivo o el bot en pausa, y la plataforma (hoy, Twitch).',
          'Qué páginas del panel se abren y qué acciones se usan (por ejemplo, crear un comando o subir un archivo), sin su contenido.',
          'Errores: su tipo, su mensaje y el lugar del código donde pasaron, después de sacarles tokens, direcciones, logins y las rutas con tu usuario del sistema.',
        ],
      },
      {
        title: 'Lo que nunca se manda',
        paragraphs: [
          'Tus nombres o ID de Twitch, los mensajes del chat, el texto de tus comandos, eventos, timers y listas, tus variables, los tokens, las direcciones que llamas, la URL del overlay, tus archivos ni tu dirección IP (PostHog está configurado para descartarla). Las estadísticas se usan solo para mejorar RungeBot, nunca se venden ni se comparten, y PostHog las guarda por un tiempo limitado.',
        ],
      },
      {
        title: 'Cómo apagar las estadísticas',
        paragraphs: [],
        items: [
          'En el panel, cada cuenta apaga las estadísticas de su canal en su configuración.',
          'En la app de escritorio, Settings las apaga para toda la instalación.',
          'En un servidor propio, la variable TELEMETRY=off las apaga para todo el servidor.',
        ],
      },
      {
        title: 'Con quién se conecta la app',
        paragraphs: [],
        items: [
          'Twitch: para iniciar sesión, leer y escribir en el chat, recibir los eventos del canal y usar la API de Twitch.',
          'GitHub: al iniciar, para ver si hay una versión nueva.',
          'PostHog, en la Unión Europea: las estadísticas anónimas y los errores de arriba, salvo que los apagues.',
          'Las direcciones que pongas en tus comandos, eventos y timers, y el servidor de IA que configures, si hay uno. Reciben lo que configures, y rigen sus propias políticas.',
          'YouTube, solo si usas los pedidos de música: mira la sección siguiente.',
          'Este sitio, rungebot.app: de aquí salen la lista de peleas de los sorteos y las páginas que muestran las peleas y las alertas ya hechas. Las peleas se abren en el overlay de tu computadora, que les da ahí mismo los nombres, los avatares y el premio, y no se los mandan a nadie. Los avatares y los clips vienen de Twitch.',
          'OBS, en tu propia computadora, para mostrar el overlay.',
        ],
      },
      {
        title: 'Pedidos de música y YouTube',
        paragraphs: [
          'Los pedidos de música están apagados hasta que los activas. Usan los Servicios de la API de YouTube: el overlay reproduce cada canción en el reproductor de YouTube, RungeBot le pide a YouTube el título de un enlace y le envía el nombre de una canción para buscarla (con tu clave de YouTube, si guardas una), y el panel le pide a su reproductor los videos de una playlist que importas. YouTube nunca recibe quién pidió una canción. Su reproductor puede usar cookies y recopila datos como en cualquier sitio.',
          'Qué hace YouTube con esos datos está en la Política de Privacidad de Google: https://policies.google.com/privacy. Puedes borrar tu clave en Música y revocarla en tu cuenta de Google.',
        ],
      },
      {
        title: 'Qué datos de Twitch usa la app',
        paragraphs: [
          'Los ID y logins del canal y del bot; los mensajes del chat y quién los manda, para correr comandos; los eventos del canal que actives (follows, suscripciones, bits, raids, canjes de puntos del canal y similares), y el estado del stream. La app los usa solo para lo que configuraste, y los guarda solo cuando se lo pides (por ejemplo, al sumar a alguien a una lista o al hacer un sorteo).',
        ],
      },
      {
        title: 'Cómo borrar tus datos',
        paragraphs: [
          'Como todo está en tu computadora, lo borras tú mismo:',
        ],
        items: [
          'Para borrar todo, desinstala RungeBot y borra su carpeta de datos (%APPDATA%\\RungeBot). Si quieres guardar una copia, exporta tu canal desde el panel antes.',
          'Para quitarle a la app el acceso a tus cuentas de Twitch, desconecta RungeBot en la configuración de Twitch, en Conexiones.',
        ],
      },
      {
        title: 'Este sitio',
        paragraphs: [
          'Es un sitio estático alojado en GitHub Pages, sin cookies. Cuenta las visitas con Cloudflare Web Analytics, que no usa cookies ni guarda direcciones IP: registra la página, de dónde llegó la visita, el país, y el navegador y el sistema. Como host, GitHub puede guardar registros técnicos (como direcciones IP) según la Declaración de Privacidad de GitHub. Las descargas salen de GitHub Releases, que cuenta cuántas veces se baja cada archivo.',
        ],
      },
      {
        title: 'Donaciones',
        paragraphs: [
          'Si donas, PayPal o Mercado Pago procesan el pago según sus propias políticas. El proyecto recibe solo lo que ellos muestran de la transferencia, y no lo usa para nada más.',
        ],
      },
      {
        title: 'Edad',
        paragraphs: [
          'RungeBot está hecho para streamers de Twitch, y Twitch pide que sus usuarios tengan al menos 13 años (o más, donde la ley local lo indique).',
        ],
      },
      {
        title: 'Cambios y contacto',
        paragraphs: [
          'Esta página cambia cuando la app cambia lo que guarda o manda. La fecha de arriba indica el último cambio, y el panel le pide a cada cuenta que acepte la versión nueva.',
          `Consultas sobre esta política: ${ABOUT.contactEmail}.`,
        ],
      },
    ],
  },
  terms: {
    title: 'Términos de uso',
    description: 'Los términos con los que se ofrece RungeBot.',
    updated: 'Última actualización: 26 de diciembre de 2026',
    intro: 'Estos términos cubren la app RungeBot y este sitio. Cada cuenta los acepta, junto con la política de privacidad, la primera vez que abre el panel; al usar RungeBot, los aceptas.',
    sections: [
      {
        title: 'Licencia',
        paragraphs: [
          'RungeBot es gratis. Su código y la app se ofrecen bajo la licencia PolyForm Noncommercial 1.0.0, que define qué puedes hacer con ellos.',
        ],
      },
      {
        title: 'Sin garantía',
        paragraphs: [
          'RungeBot se ofrece "tal cual", sin garantía de ningún tipo. Sus autores no responden por daños o pérdidas que vengan de usarlo, incluidos datos perdidos, streams interrumpidos o acciones de tu bot.',
        ],
      },
      {
        title: 'Tu responsabilidad',
        paragraphs: [
          'El bot actúa con tus cuentas de Twitch y hace lo que configuras. Eres responsable de:',
        ],
        items: [
          'Los comandos, eventos, timers, listas, overlays y mensajes que armes, y lo que manden a otros servicios.',
          'El servidor de IA que conectes y lo que responda en tu chat.',
          'La música que suena en tu stream, y tener permiso para usarla.',
          'Cumplir los Términos de Servicio y las Normas de la Comunidad de Twitch, y las leyes que te correspondan.',
          'Cuidar tu computadora y la carpeta de datos de la app.',
        ],
      },
      {
        title: 'Estadísticas anónimas',
        paragraphs: [
          'RungeBot manda estadísticas anónimas de uso y reportes de errores, como explica la política de privacidad. Las puedes apagar cuando quieras, y RungeBot funciona igual sin ellas.',
        ],
      },
      {
        title: 'Otros servicios',
        paragraphs: [
          'Twitch, GitHub, los servidores de IA y cualquier dirección que llames tienen sus propios términos, que rigen cuando RungeBot los usa en tu nombre.',
          'Si usas los pedidos de música, también aceptas los Términos del Servicio de YouTube: https://www.youtube.com/t/terms.',
        ],
      },
      {
        title: 'Donaciones',
        paragraphs: [
          'Las donaciones son aportes voluntarios para sostener el proyecto. No compran funciones, soporte, prioridad ni ningún otro derecho.',
        ],
      },
      {
        title: 'Twitch',
        paragraphs: [
          'RungeBot no está afiliado a Twitch, ni patrocinado ni respaldado por Twitch. Twitch es una marca de Twitch Interactive, Inc.',
        ],
      },
      {
        title: 'Cambios y contacto',
        paragraphs: [
          'Estos términos pueden cambiar. La fecha de arriba indica el último cambio, y el panel te pide que aceptes la versión nueva.',
          `Consultas sobre estos términos: ${ABOUT.contactEmail}.`,
        ],
      },
    ],
  },
};
