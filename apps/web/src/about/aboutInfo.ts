/**
 * Version of the terms of use and the privacy policy: the date (YYYY-MM-DD) of their last change. The landing shows
 * it, the installer's license page is built from the texts it dates, and the panel asks every account to accept it
 * again when it changes.
 */
export const LEGAL_VERSION = '2026-12-11';

/** What the About page shows about the project: one place to change it. */
export const ABOUT = {
  name: 'RungeBot',
  contactEmail: 'sebastian.nicolas.meilan@gmail.com',
  /** The public site (the landing): download, guide, privacy, and terms. */
  homeUrl: 'https://rungebot.app/',
  repositoryUrl: 'https://github.com/nicolas-meilan/RungeBot',
  /** The community's Discord server: questions, news, and ideas. */
  discordUrl: 'https://discord.gg/6Vx6qrYN4Y',
  mercadoPagoAlias: 'rungekutta',
  payPalUrl: 'https://www.paypal.com/donate/?hosted_button_id=83U8QE9H5UFMS',
  license: 'PolyForm Noncommercial 1.0.0',
  licenseUrl: 'https://polyformproject.org/licenses/noncommercial/1.0.0/',
} as const;

/** The landing's terms of use or privacy policy, in the panel's language (Spanish under /es/, English otherwise). */
export const legalPageUrl = (page: 'terms' | 'privacy', language: string | undefined): string => (
  `${ABOUT.homeUrl}${language?.startsWith('es') ? 'es/' : ''}${page}/`
);
