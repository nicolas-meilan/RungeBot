import type { ServerStartFailure } from '@runge-bot/contracts/serverProcess';

/** Texts of the app's own dialogs (the panel has its own translations). English, or Spanish for a Spanish system. */
export interface DesktopMessages {
  openLogs: string;
  close: string;
  startFailedTitle: string;
  startFailed: Record<ServerStartFailure, (port: number) => string>;
  crashedTitle: string;
  crashed: string;
  keyUnreadableTitle: string;
  keyUnreadable: (file: string) => string;
  weakKeyTitle: string;
  weakKey: string;
  loginWindowTitle: string;
}

const en: DesktopMessages = {
  openLogs: 'Open logs',
  close: 'Close',
  startFailedTitle: 'RungeBot could not start',
  startFailed: {
    'port-in-use': (port) => `Port ${port} is in use. Another RungeBot (or yarn start) may be running: close it and open RungeBot again.`,
    config: () => 'The configuration of the app is invalid.',
    database: () => 'The database could not be opened.',
    unknown: () => 'The server stopped with an error.',
  },
  crashedTitle: 'RungeBot stopped',
  crashed: 'The server stopped several times in a minute and was not restarted again.',
  keyUnreadableTitle: 'The encryption key cannot be read',
  keyUnreadable: (file) => `RungeBot cannot read its encryption key (${file}). Without it, the saved logins cannot be used, so the app does not create a new one. Restore the file, or move it away to start over (every account will have to log in again).`,
  weakKeyTitle: 'The encryption key is not protected',
  weakKey: 'This system has no keyring (such as GNOME Keyring or KWallet), so the key that protects your Twitch logins is saved almost as plain text in the data folder.',
  loginWindowTitle: 'Log in with Twitch',
};

const es: DesktopMessages = {
  openLogs: 'Abrir logs',
  close: 'Cerrar',
  startFailedTitle: 'RungeBot no pudo arrancar',
  startFailed: {
    'port-in-use': (port) => `El puerto ${port} está ocupado. Puede que haya otro RungeBot (o yarn start) corriendo: cerralo y volvé a abrir RungeBot.`,
    config: () => 'La configuración de la app no es válida.',
    database: () => 'No se pudo abrir la base de datos.',
    unknown: () => 'El servidor se detuvo con un error.',
  },
  crashedTitle: 'RungeBot se detuvo',
  crashed: 'El servidor se detuvo varias veces en un minuto y no se volvió a iniciar.',
  keyUnreadableTitle: 'No se puede leer la clave de cifrado',
  keyUnreadable: (file) => `RungeBot no puede leer su clave de cifrado (${file}). Sin ella no se pueden usar los logins guardados, así que la app no crea una nueva. Restaurá el archivo, o movelo a otro lado para empezar de cero (todas las cuentas van a tener que volver a loguearse).`,
  weakKeyTitle: 'La clave de cifrado no está protegida',
  weakKey: 'Este sistema no tiene un llavero (como GNOME Keyring o KWallet), así que la clave que protege tus logins de Twitch queda guardada casi en texto plano en la carpeta de datos.',
  loginWindowTitle: 'Iniciar sesión con Twitch',
};

/** The texts for a locale such as `es-AR` or `en-US`. */
export const getMessages = (locale: string): DesktopMessages => (locale.toLowerCase().startsWith('es') ? es : en);
