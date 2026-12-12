import { ABOUT } from '@panel/about';

/** The latest release on GitHub: where every download link points until the script finds the visitor's file. */
export const RELEASES_URL = `${ABOUT.repositoryUrl}/releases/latest`;

/**
 * The app's Store ID in the Microsoft Store (Partner Center → Product identity, `9N…`). Empty until the app is
 * published there: the page then offers only GitHub's installer. With it, Windows visitors get the Store, which
 * installs without SmartScreen's warning, and the installer stays one link below.
 */
export const MICROSOFT_STORE_ID = '';
export const MICROSOFT_STORE_URL = MICROSOFT_STORE_ID ? `https://apps.microsoft.com/detail/${MICROSOFT_STORE_ID}` : '';

/** The installer in winget (release.yml proposes each stable release): it installs without the browser's warning. */
export const WINGET_INSTALL_COMMAND = 'winget install Rungekutta.RungeBot';

/** GitHub's API for the latest stable release (public, no auth: 60 requests an hour per IP). */
export const LATEST_RELEASE_API_URL = ABOUT.repositoryUrl.replace('https://github.com/', 'https://api.github.com/repos/') + '/releases/latest';
