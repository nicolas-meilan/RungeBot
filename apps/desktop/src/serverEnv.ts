/**
 * The environment of the server process. It is built whole: of the app's own environment only what the system and
 * Node need passes through, so a variable of the user's shell (SERVER_MODE, DATA_DIR, a Twitch secret) never
 * changes how the server runs.
 */

/** System variables the server process keeps (compared without case: Windows writes Path or PATH). */
const SYSTEM_VARIABLES = new Set([
  'PATH', 'SYSTEMROOT', 'WINDIR', 'SYSTEMDRIVE', 'COMSPEC', 'PATHEXT',
  'TEMP', 'TMP', 'TMPDIR',
  'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'PROGRAMDATA',
  'LANG', 'LANGUAGE', 'LC_ALL', 'TZ',
  'XDG_RUNTIME_DIR', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME',
]);

export interface ServerEnvOptions {
  /** Absolute folder for the database, backups, exports, and overlay files (Electron's userData). */
  dataDir: string;
  /** Absolute folder with data/, the panel, and the overlay builds. */
  assetsDir: string;
  /** Absolute path of the server's log file. */
  logFile: string;
  publicClientId: string;
  encryptionKey: string;
  port: number;
  /** The app's version, which the server shows (GET /health). */
  appVersion: string;
  /** The telemetry project's key written into the bundle (empty: the server sends nothing). */
  telemetryKey: string;
  /** How the app was installed: the server sends it with its start. */
  telemetryDistribution: 'setup' | 'portable' | 'store' | 'development';
  /** The installation's switch (Settings in the panel). */
  telemetryEnabled: boolean;
}

export const buildServerEnv = (
  system: Record<string, string | undefined>,
  options: ServerEnvOptions,
): Record<string, string> => {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(system)) {
    if (value !== undefined && SYSTEM_VARIABLES.has(name.toUpperCase())) env[name] = value;
  }
  return {
    ...env,
    DATA_DIR: options.dataDir,
    ASSETS_DIR: options.assetsDir,
    LOG_FILE: options.logFile,
    DISTRIBUTION: 'desktop',
    PUBLIC_CLIENT_ID: options.publicClientId,
    ENCRYPTION_KEY: options.encryptionKey,
    PORT: String(options.port),
    // Only this computer: the panel, the Twitch login, and OBS use localhost, and Windows' firewall does not ask.
    HOST: '127.0.0.1',
    APP_VERSION: options.appVersion,
    SERVER_MODE: 'all',
    TELEMETRY: options.telemetryEnabled ? 'on' : 'off',
    TELEMETRY_KEY: options.telemetryKey,
    TELEMETRY_DISTRIBUTION: options.telemetryDistribution,
  };
};
