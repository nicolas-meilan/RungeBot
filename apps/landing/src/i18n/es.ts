import type { Messages } from './types';

export const es: Messages = {
  meta: {
    title: 'RungeBot: bot de chat y overlay para OBS, gratis',
    description: 'Comandos, eventos, timers, listas, respuestas con IA y alertas en OBS para tu canal de Twitch. Gratis, y corre en tu compu.',
  },
  header: {
    home: 'Inicio de RungeBot',
    language: 'Idioma',
    github: 'RungeBot en GitHub',
  },
  footer: {
    license: 'Licencia',
    contact: 'Contacto',
    privacy: 'Privacidad',
    terms: 'Términos',
    notAffiliated: 'RungeBot no está afiliado a Twitch ni respaldado por Twitch.',
  },
  home: {
    title: 'Tu bot de chat y overlay para OBS, en tu propia compu',
    lead: 'Comandos, eventos, timers, listas, respuestas con IA y alertas para tu stream. Gratis, y tus datos no salen de tu PC.',
    releases: 'Descargar desde GitHub',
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
        title: 'Este sitio',
        paragraphs: [
          'Es un sitio estático alojado en GitHub Pages, sin cookies ni analítica. Como host, GitHub puede guardar registros técnicos (como direcciones IP) según la Declaración de Privacidad de GitHub. Las descargas salen de GitHub Releases.',
        ],
      },
      {
        title: 'Cambios',
        paragraphs: [
          'Esta página cambia cuando la app cambia lo que guarda o manda (por ejemplo, cuando lleguen la medición de uso o el panel web). La fecha de arriba indica el último cambio.',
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
        title: 'Twitch',
        paragraphs: [
          'RungeBot no está afiliado a Twitch, ni patrocinado ni respaldado por Twitch. Twitch es una marca de Twitch Interactive, Inc.',
        ],
      },
      {
        title: 'Cambios',
        paragraphs: [
          'Estos términos pueden cambiar. La fecha de arriba indica el último cambio.',
        ],
      },
    ],
  },
};
