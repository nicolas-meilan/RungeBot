import { ABOUT } from '@panel/about';

/** The latest release on GitHub: where every download link points until the script finds the visitor's file. */
export const RELEASES_URL = `${ABOUT.repositoryUrl}/releases/latest`;

/** GitHub's API for the latest stable release (public, no auth: 60 requests an hour per IP). */
export const LATEST_RELEASE_API_URL = ABOUT.repositoryUrl.replace('https://github.com/', 'https://api.github.com/repos/') + '/releases/latest';

/** The user guide: the README until the panel's guide is published here (G6). */
export const GUIDE_URL = `${ABOUT.repositoryUrl}#readme`;
