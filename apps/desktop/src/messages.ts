import type { ServerNotice, ServerStartFailure } from '@runge-bot/contracts/serverProcess';
import type { ServerStatus } from './menus';

/** Texts of the app's own dialogs, menus, and notifications (the panel has its own translations). English, or Spanish for a Spanish system. */
export interface DesktopMessages {
  openLogs: string;
  close: string;
  cancel: string;
  startFailedTitle: string;
  startFailed: Record<Exclude<ServerStartFailure, 'port-in-use'>, string>;
  /** The server's port is taken: by another RungeBot, or by another program. */
  portInUse: {
    rungeBotTitle: string;
    rungeBot: (version: string) => string;
    otherTitle: string;
    other: (port: number) => string;
    openPanel: string;
    retry: string;
    quit: string;
  };
  crashedTitle: string;
  crashed: string;
  keyUnreadableTitle: string;
  keyUnreadable: (file: string) => string;
  weakKeyTitle: string;
  weakKey: string;
  loginWindowTitle: string;
  trayStatus: Record<ServerStatus | 'withProblems', string>;
  /** A notice as a line of the tray menu. */
  noticeLine: (notice: ServerNotice) => string;
  /** A notice as a notification. */
  noticeNotification: (notice: ServerNotice) => { title: string; body: string };
  serverRestarted: { title: string; body: string };
  trayHint: { title: string; body: string };
  overlayUrlCopied: (channel: string) => string;
  menu: {
    openPanel: string;
    copyOverlayUrl: string;
    restartBot: string;
    startWithSystem: string;
    /** The Store package's item: it opens the system's startup settings. */
    startWithSystemSettings: string;
    help: string;
    quit: string;
    openDataFolder: string;
    openLogs: string;
    backupNow: string;
    saveRecoveryKey: string;
    importRecoveryKey: string;
    website: string;
    terms: string;
    privacy: string;
    about: string;
  };
  backupDone: (file: string) => string;
  backupFailed: string;
  showInFolder: string;
  recoveryKeyFilter: string;
  saveKeyWarningTitle: string;
  saveKeyWarning: string;
  saveKeyContinue: string;
  keySaved: (file: string) => string;
  importKeyTitle: string;
  importKeyConfirm: string;
  importKeyContinue: string;
  importKeyInvalid: string;
  keyImported: (previousFile: string | undefined) => string;
  actionFailed: string;
  update: {
    /** The dialog at startup. */
    availableTitle: (version: string) => string;
    available: (current: string) => string;
    availableManual: (current: string) => string;
    installAndRestart: string;
    openDownload: string;
    notNow: string;
    /** A notification when the app started hidden in the tray. */
    notification: (version: string) => { title: string; body: string };
    failedTitle: string;
    /** Tray items. */
    trayInstall: (version: string) => string;
    trayDownload: (version: string) => string;
    trayDownloading: (version: string, percent: number) => string;
    trayCancel: string;
    trayInstalling: (version: string) => string;
    trayRetry: (version: string) => string;
  };
}

const en: DesktopMessages = {
  openLogs: 'Open logs',
  close: 'Close',
  cancel: 'Cancel',
  startFailedTitle: 'RungeBot could not start',
  startFailed: {
    config: 'The configuration of the app is invalid.',
    database: 'The database could not be opened.',
    unknown: 'The server stopped with an error.',
  },
  portInUse: {
    rungeBotTitle: 'RungeBot is already open',
    rungeBot: (version) => `Another copy of RungeBot (version ${version}) is running on this computer, and only one can run at a time. It may be in the system tray, next to the clock.\n\nTo use this one, quit the other from its tray icon and choose Retry.\n\nWe recommend keeping a single installation. If you have two (for example, the one from the website and the one from the Microsoft Store), uninstall the one you do not use. Each has its own data: export what you want to keep first.`,
    otherTitle: 'Another program is using RungeBot\'s port',
    other: (port) => `RungeBot needs port ${port} for the Twitch login and the OBS overlays, and another program on this computer is using it.\n\nClose that program and choose Retry. If you do not know which one it is, restart the computer.`,
    openPanel: 'Open its panel',
    retry: 'Retry',
    quit: 'Quit',
  },
  crashedTitle: 'RungeBot stopped',
  crashed: 'The server stopped several times in a minute and was not restarted again.',
  keyUnreadableTitle: 'The encryption key cannot be read',
  keyUnreadable: (file) => `RungeBot cannot read its encryption key (${file}). Without it, the saved logins cannot be used, so the app does not create a new one. Restore the file, or move it away to start over (every account will have to log in again).`,
  weakKeyTitle: 'The encryption key is not protected',
  weakKey: 'This system has no keyring (such as GNOME Keyring or KWallet), so the key that protects your Twitch logins is saved almost as plain text in the data folder.',
  loginWindowTitle: 'Log in with Twitch',
  trayStatus: {
    starting: 'Starting…',
    running: 'Running',
    stopped: 'Stopped',
    withProblems: 'Running, with problems',
  },
  noticeLine: (notice) => (notice.kind === 'login-expired'
    ? `${notice.account}: log in again`
    : `${notice.channel}: the channel did not start`),
  noticeNotification: (notice) => (notice.kind === 'login-expired'
    ? { title: 'A Twitch login expired', body: `${notice.account} has to log in again from the panel.` }
    : { title: 'A channel did not start', body: `The bot could not start in ${notice.channel}. The logs have the details.` }),
  serverRestarted: { title: 'RungeBot restarted', body: 'The server stopped unexpectedly and was started again.' },
  trayHint: { title: 'RungeBot is still running', body: 'The bot keeps running in the tray. Use Quit in its menu to stop it.' },
  overlayUrlCopied: (channel) => `Overlay URL of ${channel} copied. Keep it secret.`,
  menu: {
    openPanel: 'Open panel',
    copyOverlayUrl: 'Copy overlay URL',
    restartBot: 'Restart bot',
    startWithSystem: 'Start with the system',
    startWithSystemSettings: 'Start with Windows…',
    help: 'Help',
    quit: 'Quit',
    openDataFolder: 'Open data folder',
    openLogs: 'Open logs',
    backupNow: 'Back up now',
    saveRecoveryKey: 'Save recovery key…',
    importRecoveryKey: 'Import recovery key…',
    website: 'RungeBot website',
    terms: 'Terms of use',
    privacy: 'Privacy policy',
    about: 'About RungeBot',
  },
  backupDone: (file) => `Database backed up to ${file}.`,
  backupFailed: 'The backup could not be written.',
  showInFolder: 'Show in folder',
  recoveryKeyFilter: 'Recovery key',
  saveKeyWarningTitle: 'Save the recovery key',
  saveKeyWarning: 'The recovery key opens the saved Twitch logins and variables of any backup of this app. Keep the file in a safe place and never share it.',
  saveKeyContinue: 'Save…',
  keySaved: (file) => `Recovery key saved to ${file}.`,
  importKeyTitle: 'Import a recovery key',
  importKeyConfirm: 'The imported key replaces the current one and the server restarts. Logins and variables saved with the current key will not be readable anymore (a copy of the current key is kept in the data folder). Use it to open a database copied from another computer or from yarn start.',
  importKeyContinue: 'Choose file…',
  importKeyInvalid: 'The file has no valid key: it must be a recovery key saved by RungeBot, or a .env file with ENCRYPTION_KEY (at least 32 characters).',
  keyImported: (previousFile) => `Key imported. The server restarts with it.${previousFile ? ` The previous key was kept in ${previousFile}.` : ''}`,
  actionFailed: 'Something went wrong',
  update: {
    availableTitle: (version) => `RungeBot ${version} is available`,
    available: (current) => `You have ${current}. Update now? The bot stops for a moment, the new version is installed, and RungeBot opens again. Your channels and settings are kept.`,
    availableManual: (current) => `You have ${current}. This copy of RungeBot cannot update itself: download the new version from its release page.`,
    installAndRestart: 'Update and restart',
    openDownload: 'Open the download page',
    notNow: 'Not now',
    notification: (version) => ({ title: `RungeBot ${version} is available`, body: 'Open RungeBot to update it.' }),
    failedTitle: 'The update failed',
    trayInstall: (version) => `Update to ${version} and restart`,
    trayDownload: (version) => `Download ${version}…`,
    trayDownloading: (version, percent) => `Downloading ${version}… ${percent}%`,
    trayCancel: 'Cancel the download',
    trayInstalling: (version) => `Installing ${version}…`,
    trayRetry: (version) => `Retry the update to ${version}`,
  },
};

const es: DesktopMessages = {
  openLogs: 'Abrir logs',
  close: 'Cerrar',
  cancel: 'Cancelar',
  startFailedTitle: 'RungeBot no pudo arrancar',
  startFailed: {
    config: 'La configuración de la app no es válida.',
    database: 'No se pudo abrir la base de datos.',
    unknown: 'El servidor se detuvo con un error.',
  },
  portInUse: {
    rungeBotTitle: 'RungeBot ya está abierto',
    rungeBot: (version) => `Otra copia de RungeBot (versión ${version}) está funcionando en esta computadora, y solo puede haber una a la vez. Puede estar en la bandeja del sistema, junto al reloj.\n\nPara usar esta, sal de la otra desde su icono de la bandeja y elige Reintentar.\n\nTe recomendamos tener una sola instalación. Si tienes dos (por ejemplo, la de la web y la de Microsoft Store), desinstala la que no uses. Cada una tiene sus propios datos: antes exporta lo que quieras conservar.`,
    otherTitle: 'Otro programa está usando el puerto de RungeBot',
    other: (port) => `RungeBot necesita el puerto ${port} para el login de Twitch y los overlays de OBS, y otro programa de esta computadora lo está usando.\n\nCierra ese programa y elige Reintentar. Si no sabes cuál es, reinicia la computadora.`,
    openPanel: 'Abrir su panel',
    retry: 'Reintentar',
    quit: 'Salir',
  },
  crashedTitle: 'RungeBot se detuvo',
  crashed: 'El servidor se detuvo varias veces en un minuto y no se volvió a iniciar.',
  keyUnreadableTitle: 'No se puede leer la clave de cifrado',
  keyUnreadable: (file) => `RungeBot no puede leer su clave de cifrado (${file}). Sin ella no se pueden usar los logins guardados, así que la app no crea una nueva. Restaura el archivo, o muévelo a otro lado para empezar de cero (todas las cuentas van a tener que volver a loguearse).`,
  weakKeyTitle: 'La clave de cifrado no está protegida',
  weakKey: 'Este sistema no tiene un llavero (como GNOME Keyring o KWallet), así que la clave que protege tus logins de Twitch queda guardada casi en texto plano en la carpeta de datos.',
  loginWindowTitle: 'Iniciar sesión con Twitch',
  trayStatus: {
    starting: 'Iniciando…',
    running: 'Corriendo',
    stopped: 'Detenido',
    withProblems: 'Corriendo, con problemas',
  },
  noticeLine: (notice) => (notice.kind === 'login-expired'
    ? `${notice.account}: vuelve a iniciar sesión`
    : `${notice.channel}: el canal no arrancó`),
  noticeNotification: (notice) => (notice.kind === 'login-expired'
    ? { title: 'Venció un login de Twitch', body: `${notice.account} tiene que volver a iniciar sesión desde el panel.` }
    : { title: 'Un canal no arrancó', body: `El bot no pudo arrancar en ${notice.channel}. Los detalles están en los logs.` }),
  serverRestarted: { title: 'RungeBot se reinició', body: 'El servidor se detuvo sin aviso y se volvió a iniciar.' },
  trayHint: { title: 'RungeBot sigue funcionando', body: 'El bot sigue funcionando en la bandeja. Para detenerlo, usa Salir en su menú.' },
  overlayUrlCopied: (channel) => `URL del overlay de ${channel} copiada. No la compartas.`,
  menu: {
    openPanel: 'Abrir panel',
    copyOverlayUrl: 'Copiar URL del overlay',
    restartBot: 'Reiniciar bot',
    startWithSystem: 'Iniciar con el sistema',
    startWithSystemSettings: 'Iniciar con Windows…',
    help: 'Ayuda',
    quit: 'Salir',
    openDataFolder: 'Abrir carpeta de datos',
    openLogs: 'Abrir logs',
    backupNow: 'Hacer backup ahora',
    saveRecoveryKey: 'Guardar clave de recuperación…',
    importRecoveryKey: 'Importar clave de recuperación…',
    website: 'Sitio web de RungeBot',
    terms: 'Términos de uso',
    privacy: 'Política de privacidad',
    about: 'Acerca de RungeBot',
  },
  backupDone: (file) => `Backup de la base guardado en ${file}.`,
  backupFailed: 'No se pudo hacer el backup.',
  showInFolder: 'Mostrar en la carpeta',
  recoveryKeyFilter: 'Clave de recuperación',
  saveKeyWarningTitle: 'Guardar la clave de recuperación',
  saveKeyWarning: 'La clave de recuperación abre los logins de Twitch y las variables guardadas en cualquier backup de esta app. Guarda el archivo en un lugar seguro y no lo compartas nunca.',
  saveKeyContinue: 'Guardar…',
  keySaved: (file) => `Clave de recuperación guardada en ${file}.`,
  importKeyTitle: 'Importar una clave de recuperación',
  importKeyConfirm: 'La clave importada reemplaza a la actual y el servidor se reinicia. Los logins y variables guardados con la clave actual ya no se van a poder leer (queda una copia de la clave actual en la carpeta de datos). Sirve para abrir una base copiada de otra computadora o de yarn start.',
  importKeyContinue: 'Elegir archivo…',
  importKeyInvalid: 'El archivo no tiene una clave válida: tiene que ser una clave de recuperación guardada por RungeBot, o un .env con ENCRYPTION_KEY (de al menos 32 caracteres).',
  keyImported: (previousFile) => `Clave importada. El servidor se reinicia con ella.${previousFile ? ` La clave anterior quedó en ${previousFile}.` : ''}`,
  actionFailed: 'Algo salió mal',
  update: {
    availableTitle: (version) => `Está disponible RungeBot ${version}`,
    available: (current) => `Tienes la ${current}. ¿Actualizar ahora? El bot se detiene un momento, se instala la versión nueva y RungeBot se vuelve a abrir. Tus canales y ajustes se conservan.`,
    availableManual: (current) => `Tienes la ${current}. Esta copia de RungeBot no se puede actualizar sola: descarga la versión nueva desde su página.`,
    installAndRestart: 'Actualizar y reiniciar',
    openDownload: 'Abrir la página de descarga',
    notNow: 'Ahora no',
    notification: (version) => ({ title: `Está disponible RungeBot ${version}`, body: 'Abre RungeBot para actualizarlo.' }),
    failedTitle: 'No se pudo actualizar',
    trayInstall: (version) => `Actualizar a ${version} y reiniciar`,
    trayDownload: (version) => `Descargar ${version}…`,
    trayDownloading: (version, percent) => `Descargando ${version}… ${percent}%`,
    trayCancel: 'Cancelar la descarga',
    trayInstalling: (version) => `Instalando ${version}…`,
    trayRetry: (version) => `Reintentar la actualización a ${version}`,
  },
};

/** The texts for a locale such as `es-AR` or `en-US`. */
export const getMessages = (locale: string): DesktopMessages => (locale.toLowerCase().startsWith('es') ? es : en);
