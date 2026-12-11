import { ABOUT } from '@panel/about';
import type { Messages } from './types';

export const es: Messages = {
  meta: {
    title: 'RungeBot: bot de Twitch gratis con alertas para OBS e IA',
    description: 'Bot de chat para Twitch con comandos, timers, sorteos, alertas en OBS por eventos y por comandos con texto a voz, y tu propia IA. Gratis y sin suscripciones.',
    imageAlt: 'RungeBot: tu chat de Twitch, en piloto automático',
  },
  header: {
    home: 'Inicio de RungeBot',
    language: 'Idioma',
    github: 'RungeBot en GitHub',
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
  },
  home: {
    nav: {
      features: 'Funciones',
      compare: 'Comparar',
      data: 'Tus datos',
      faq: 'Preguntas',
      donate: 'Donar',
      download: 'Descargar',
      guide: 'Guía',
    },
    soon: 'Próximamente',
    soonShort: 'muy pronto',
    download: {
      macLabel: 'Descargar para macOS',
      linuxLabel: 'Descargar para Linux',
      version: 'Versión {version} · {date}',
      portable: 'Portable',
      deb: 'Paquete .deb',
      all: 'Todas las descargas',
      unsupported: 'Todavía no hay versión para {system}: llega muy pronto.',
      mobile: 'RungeBot corre en una compu: abrí esta página en tu PC para descargarlo.',
      smartScreen: 'Windows puede avisarte porque la app todavía no está firmada.',
      smartScreenLink: 'Qué hacer',
    },
    hero: {
      title: 'Tu chat de Twitch, en',
      titleShine: 'piloto automático.',
      lead: 'RungeBot responde comandos, agradece cada follow y raid, maneja tus timers y sorteos, y muestra alertas con voz en tu overlay de OBS. Corre en tu propia compu: gratis, privado y listo en minutos.',
      download: 'Descargar para Windows',
      requirements: 'Windows 10 / 11 · 64 bits',
      web: 'Panel web',
      webText: 'Desde cualquier navegador, sin instalar',
      guide: 'Leé la guía',
      stageLabel: 'El panel de RungeBot, el chat del stream con el bot respondiendo y una alerta en el overlay de OBS',
      panelMenu: ['Comandos', 'Eventos', 'Timers', 'Listas', 'Overlay', 'Ajustes'],
      running: 'Bot corriendo en #streamer',
      chat: 'Chat del stream',
      newFollower: 'Nuevo seguidor',
    },
    features: {
      title: 'Todo lo que tu stream necesita, en una app',
      lead: 'Sin suscripciones, sin código. Lo editás todo desde un panel pensado para streamers y sus mods.',
      commands: {
        title: 'Comandos que hacen más que responder',
        text: 'Armá respuestas con variables, elecciones al azar, condiciones y llamadas a cualquier API. Cooldowns, comandos solo para mods y alias, a un click.',
        ticks: ['Plantillas con {USER.displayName}, {random}, {if} y listas', 'Llamá APIs externas y usá la respuesta en el chat'],
      },
      events: {
        title: 'Cada follow, sub y raid se nota',
        text: 'Reaccioná a follows, suscripciones, bits, raids y recompensas de puntos con mensajes, alertas en el overlay y texto a voz.',
        ticks: ['Eventos de Twitch y canjes de puntos del canal', 'Timers que solo corren mientras estás en vivo'],
        follow: 'empezó a seguirte',
        sub: 'se suscribió hace 6 meses',
        raid: 'hizo raid con 42 viewers',
      },
      lists: {
        title: 'Colas y sorteos sin planillas',
        text: 'Las listas guardan quién juega después con vos, quién entró al sorteo o lo que necesites, y se limpian solas cuando vencen.',
        playing: 'jugando',
      },
      overlay: {
        title: 'Alertas con voz, directo a OBS',
        text: 'Diseñá tu overlay con imágenes, videos, texto enriquecido y texto a voz, y pegá una sola URL en OBS como fuente de navegador. Probalo desde el panel antes de salir en vivo.',
        newSub: 'Nuevo sub',
      },
      ai: {
        title: 'Tu propia IA en el chat',
        text: 'Conectá cualquier IA que hable la API de OpenAI, como LM Studio, Ollama o vLLM corriendo en tu compu. Arrobá al bot y te responde en el chat, o ejecuta el comando justo por vos.',
        ticks: ['Tu modelo: elegilo y cuántos mensajes recuerda', 'Corre en local: gratis, privado y sin límites de uso', 'Elegí qué la despierta: una mención o tu propio disparador'],
        connected: 'Conectada',
        url: 'URL del servidor',
        model: 'Modelo',
      },
    },
    compare: {
      kicker: '¿Por qué RungeBot?',
      title: 'Un bot, tus alertas y tu IA, en una sola app',
      lead: 'Comandos, alertas e IA en un solo panel, sin vueltas. Gratis y sin suscripciones.',
      caption: 'RungeBot comparado con otros bots y otras apps de alertas',
      columns: { feature: 'Función', us: 'RungeBot', bots: 'Otros bots', alerts: 'Otras apps de alertas' },
      support: { yes: 'Sí', no: 'No', limited: 'Limitado' },
      rows: [
        { label: 'Comandos, timers y sorteos', bots: 'yes', alerts: 'yes' },
        { label: 'Alertas en OBS por eventos y por', highlight: 'comandos', bots: 'no', alerts: 'limited' },
        { label: 'Tu propia IA en el chat', bots: 'no', alerts: 'no' },
        { label: 'Tu canal entero en un archivo, para llevarlo a donde quieras', bots: 'no', alerts: 'no' },
        { label: 'Código fuente en GitHub', bots: 'no', alerts: 'no' },
      ],
      note: 'Comparación general a diciembre de 2026; cada herramienta puede variar. Otros bots: por ejemplo Nightbot. Otras apps de alertas: por ejemplo StreamElements.',
      download: 'Descargalo gratis',
      guide: 'Mirá cómo se arma un comando',
    },
    upcoming: {
      kicker: 'En camino',
      title: 'RungeBot recién empieza',
      lead: 'Windows ya está disponible. Esto es lo que se viene.',
      web: 'Panel web',
      webText: 'Tu bot en la nube: sigue andando con la compu apagada y lo manejás desde cualquier navegador, en el celu o en la notebook de tu mod. El mismo panel, sin instalar nada.',
      webBar: 'RungeBot · panel web',
      webPoints: ['Tu compu, apagada', 'Editá desde el celu', 'Tus mods, desde donde sea'],
      linux: 'AppImage y .deb, con las mismas actualizaciones automáticas que en Windows.',
      mac: 'Versiones nativas para Mac con Apple Silicon e Intel.',
      star: 'Dale una estrella al repo y enterate primero',
    },
    data: {
      title: 'Tus datos, bajo tu control',
      lead: 'Los comandos, overlays y logins de Twitch de tu canal son tuyos. Corra donde corra RungeBot, quedan protegidos.',
      desktop: 'App de escritorio',
      available: 'Disponible',
      desktopPoints: [
        { lead: 'Todo queda en tu compu.', text: 'Comandos, overlays, archivos y logins viven en la carpeta de la app. Nada viaja a nuestros servidores.' },
        { lead: 'Logins cifrados.', text: 'Los tokens de Twitch se cifran con AES-256 y la clave la custodia tu sistema operativo.' },
        { lead: 'Backups automáticos.', text: 'Uno por día, se guardan los últimos siete, más un backup con un click y una clave de recuperación que podés guardar.' },
        { lead: 'Llevalo a donde quieras.', text: 'Exportá todo tu canal a un archivo e importalo donde sea.' },
      ],
      web: 'Panel web',
      webPoints: [
        { lead: 'Entrás con Twitch.', text: 'Sin contraseñas nuevas para crear ni filtrar.' },
        { lead: 'Cifrado en reposo.', text: 'Tokens y variables secretas se guardan cifrados, nunca en texto plano.' },
        { lead: 'Vos decidís quién entra.', text: 'Solo vos y los mods que habilites abren tu panel. Sesiones seguras, sin cookies de terceros.' },
        { lead: 'Sin ataduras.', text: 'Descargá tu canal cuando quieras y pasalo a la app de escritorio.' },
      ],
    },
    steps: {
      title: 'En vivo en tres pasos',
      items: [
        { title: 'Instalá', text: 'Bajá el instalador para Windows y abrí RungeBot. Sin Node, sin terminal, sin archivos de configuración.' },
        { title: 'Entrá con Twitch', text: 'Conectá tu canal y elegí la cuenta del bot: una segunda cuenta o la tuya.' },
        { title: 'Sumá el overlay a OBS', text: 'Copiá la URL del overlay desde la bandeja y agregala como fuente de navegador. Listo.' },
      ],
    },
    faq: {
      kicker: 'Preguntas frecuentes',
      title: '¿Dudas?',
      titleShine: 'Las resolvemos.',
      lead: 'Lo que más nos preguntan antes de instalar RungeBot.',
      help: {
        title: '¿No encontrás tu respuesta?',
        text: 'La guía explica cada pantalla con ejemplos listos para copiar.',
        guide: 'Leé la guía',
        ask: 'Preguntá en GitHub',
      },
      items: [
        { id: 'faq-smartscreen', question: 'Windows dice que protegió mi PC. ¿Es seguro?', answer: 'RungeBot todavía no está firmado, así que SmartScreen avisa como con cualquier app nueva. Tocá "Más información" y "Ejecutar de todas formas". El código está abierto en GitHub, y cada release lista el checksum de cada archivo.' },
        { question: '¿Es gratis?', answer: 'Sí. Es gratis para streamers, con la licencia PolyForm Noncommercial. Las donaciones ayudan a seguirlo.' },
        { question: '¿Necesito saber programar?', answer: 'No. Todo se arma desde el panel: comandos, eventos, timers, listas y el overlay. Las variables como {USER.displayName} son opcionales, y la guía tiene ejemplos listos para copiar.' },
        { question: '¿Funciona con OBS?', answer: 'Sí. Copiás la URL del overlay y la agregás como fuente de navegador en OBS, o en cualquier programa de streaming que acepte fuentes de navegador.' },
        { question: '¿Puedo usarlo junto con otro bot?', answer: 'Sí. RungeBot es una cuenta más en tu chat, así que puede convivir con el bot que ya usás mientras pasás tus comandos.' },
        { question: '¿Tengo que dejar la compu prendida?', answer: 'Con la app de escritorio, el bot corre mientras RungeBot está abierto; si cerrás la ventana sigue en la bandeja. El panel web lo va a correr en la nube, así que no va a hacer falta.' },
        { question: '¿La IA cuesta plata?', answer: 'No si la corrés vos: LM Studio y Ollama son gratis y corren en tu compu. RungeBot funciona con cualquier servidor que hable la API de OpenAI.' },
      ],
    },
    cta: {
      title: '¿Listo para tu',
      titleShine: 'próximo stream?',
      text: 'Gratis, en español e inglés, listo en cinco minutos.',
    },
    donate: {
      title: '¿Te sirve? Invitale un café',
      text: 'RungeBot se hace en tiempo libre. Cualquier donación ayuda a pagar las próximas funciones.',
      payPalText: 'Desde cualquier país.',
      payPalButton: 'Donar con PayPal',
      mercadoPagoText: 'Solo Argentina. Transferí a este alias:',
      copy: 'Copiar',
      copied: 'Copiado',
    },
  },
  privacy: {
    title: 'Política de privacidad',
    description: 'Qué guarda la app de RungeBot, qué manda y a quién, y qué junta este sitio.',
    updated: 'Última actualización: 10 de diciembre de 2026',
    intro: 'RungeBot es un bot de chat con overlay para OBS que corre en tu propia compu. Esta página explica qué guarda la app de escritorio, con quién se conecta y qué junta este sitio. En corto: tus datos quedan en tu compu, y el proyecto RungeBot no recibe ninguno.',
    sections: [
      {
        title: 'Qué guarda la app, en tu compu',
        paragraphs: [
          'Todo vive en la carpeta de datos de la app (%APPDATA%\\RungeBot en Windows):',
        ],
        items: [
          'Tus cuentas de Twitch (la del canal y la del bot): ID, login y sus tokens de acceso. Los tokens van cifrados con AES-256-GCM, y la clave la protege tu sistema operativo.',
          'Lo que configurás: comandos, eventos, timers, listas, variables (también cifradas), el overlay y los archivos que le subís.',
          'Las sesiones del panel, un archivo de log y un backup diario de la base (se guardan los últimos 7).',
        ],
      },
      {
        title: 'Lo que la app no hace',
        paragraphs: [
          'No guarda los mensajes del chat: los lee para responder comandos y los olvida. No tiene analítica, telemetría ni publicidad, y no le manda nada al proyecto RungeBot.',
        ],
      },
      {
        title: 'Con quién se conecta la app',
        paragraphs: [],
        items: [
          'Twitch: para iniciar sesión, leer y escribir en el chat, recibir los eventos del canal y usar la API de Twitch.',
          'GitHub: al iniciar, para ver si hay una versión nueva.',
          'Las direcciones que pongas en tus comandos, eventos y timers, y el servidor de IA que configures, si hay uno. Reciben lo que configures, y rigen sus propias políticas.',
          'OBS, en tu propia compu, para mostrar el overlay.',
        ],
      },
      {
        title: 'Qué datos de Twitch usa la app',
        paragraphs: [
          'Los ID y logins del canal y del bot; los mensajes del chat y quién los manda, para correr comandos; los eventos del canal que actives (follows, suscripciones, bits, raids, canjes de puntos del canal y similares), y el estado del stream. La app los usa solo para lo que configuraste, y los guarda solo cuando se lo pedís (por ejemplo, al sumar a alguien a una lista).',
        ],
      },
      {
        title: 'Cómo borrar tus datos',
        paragraphs: [
          'Como todo está en tu compu, lo borrás vos:',
        ],
        items: [
          'Para borrar todo, desinstalá RungeBot y borrá su carpeta de datos (%APPDATA%\\RungeBot). Si querés guardar una copia, exportá tu canal desde el panel antes.',
          'Para quitarle a la app el acceso a tus cuentas de Twitch, desconectá RungeBot en la configuración de Twitch, en Conexiones.',
        ],
      },
      {
        title: 'Este sitio',
        paragraphs: [
          'Es un sitio estático alojado en GitHub Pages, sin cookies ni analítica. Como host, GitHub puede guardar registros técnicos (como direcciones IP) según la Declaración de Privacidad de GitHub. Las descargas salen de GitHub Releases.',
        ],
      },
      {
        title: 'Donaciones',
        paragraphs: [
          'Si donás, PayPal o Mercado Pago procesan el pago según sus propias políticas. El proyecto recibe solo lo que ellos muestran de la transferencia, y no lo usa para nada más.',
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
          'Esta página cambia cuando la app cambia lo que guarda o manda (por ejemplo, cuando lleguen la medición de uso o el panel web). La fecha de arriba indica el último cambio.',
          `Consultas sobre esta política: ${ABOUT.contactEmail}.`,
        ],
      },
    ],
  },
  terms: {
    title: 'Términos de uso',
    description: 'Los términos con los que se ofrece RungeBot.',
    updated: 'Última actualización: 10 de diciembre de 2026',
    intro: 'Estos términos cubren la app RungeBot y este sitio. Al usarlos, los aceptás.',
    sections: [
      {
        title: 'Licencia',
        paragraphs: [
          'RungeBot es gratis. Su código y la app se ofrecen bajo la licencia PolyForm Noncommercial 1.0.0, que define qué podés hacer con ellos.',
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
          'El bot actúa con tus cuentas de Twitch y hace lo que configurás. Sos responsable de:',
        ],
        items: [
          'Los comandos, eventos, timers, listas, overlays y mensajes que armes, y lo que manden a otros servicios.',
          'El servidor de IA que conectes y lo que responda en tu chat.',
          'Cumplir los Términos de Servicio y las Normas de la Comunidad de Twitch, y las leyes que te correspondan.',
          'Cuidar tu compu y la carpeta de datos de la app.',
        ],
      },
      {
        title: 'Otros servicios',
        paragraphs: [
          'Twitch, GitHub, los servidores de IA y cualquier dirección que llames tienen sus propios términos, que rigen cuando RungeBot los usa por vos.',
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
          'Estos términos pueden cambiar. La fecha de arriba indica el último cambio.',
          `Consultas sobre estos términos: ${ABOUT.contactEmail}.`,
        ],
      },
    ],
  },
};
