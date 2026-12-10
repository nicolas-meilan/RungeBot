import type { Messages } from './types';

export const en: Messages = {
  meta: {
    title: 'RungeBot: a free Twitch chat bot and OBS overlay',
    description: 'Commands, events, timers, lists, AI answers, and OBS alerts for your Twitch channel. Free, and it runs on your own computer.',
  },
  header: {
    home: 'RungeBot home',
    language: 'Language',
    github: 'RungeBot on GitHub',
  },
  footer: {
    license: 'License',
    contact: 'Contact',
    privacy: 'Privacy',
    terms: 'Terms',
    notAffiliated: 'RungeBot is not affiliated with or endorsed by Twitch.',
  },
  home: {
    title: 'Your chat bot and OBS overlay, on your own computer',
    lead: 'Commands, events, timers, lists, AI answers, and alerts for your stream. Free, and your data never leaves your PC.',
    releases: 'Download from GitHub',
  },
  privacy: {
    title: 'Privacy policy',
    description: 'What the RungeBot app stores, what it sends and to whom, and what this website collects.',
    updated: 'Last updated: December 10, 2026',
    intro: 'RungeBot is a chat bot and OBS overlay that you run on your own computer. This page explains what the desktop app stores, who it connects to, and what this website collects. In short: your data stays on your computer, and the RungeBot project receives none of it.',
    sections: [
      {
        title: 'What the app stores, on your computer',
        paragraphs: [
          'Everything lives in the app\'s data folder (%APPDATA%\\RungeBot on Windows):',
        ],
        items: [
          'Your Twitch accounts (the broadcaster and the bot): ID, login, and their access tokens. Tokens are encrypted with AES-256-GCM, and the key is protected by your operating system.',
          'What you set up: commands, events, timers, lists, variables (encrypted too), the overlay, and the files you upload to it.',
          'Panel sessions, a log file, and a daily backup of the database (the last 7 are kept).',
        ],
      },
      {
        title: 'What the app does not do',
        paragraphs: [
          'It does not keep chat messages: it reads them to answer commands and forgets them. It has no analytics, no telemetry, and no ads, and it sends nothing to the RungeBot project.',
        ],
      },
      {
        title: 'Who the app connects to',
        paragraphs: [],
        items: [
          'Twitch: to log in, read and send chat, receive channel events, and use the Twitch API.',
          'GitHub: at startup, to check for a newer version.',
          'The addresses you put in your commands, events, and timers, and the AI server you set up, if any. They get what you configure, and their own policies apply.',
          'OBS, on your own computer, to show the overlay.',
        ],
      },
      {
        title: 'Twitch data the app uses',
        paragraphs: [
          'The IDs and logins of the broadcaster and the bot; chat messages and who sent them, to run commands; the channel events you turn on (follows, subscriptions, cheers, raids, channel point redemptions, and the like); and the stream status. The app uses them only for what you set up, and stores them only when you ask it to (for example, adding a viewer to a list).',
        ],
      },
      {
        title: 'This website',
        paragraphs: [
          'This is a static site hosted on GitHub Pages, with no cookies and no analytics. As the host, GitHub may keep technical logs (such as IP addresses) under the GitHub Privacy Statement. Downloads come from GitHub Releases.',
        ],
      },
      {
        title: 'Changes',
        paragraphs: [
          'This page changes when the app changes what it stores or sends (for example, when usage measurement or the web panel arrive). The date at the top shows the last change.',
        ],
      },
    ],
  },
  terms: {
    title: 'Terms of use',
    description: 'The terms under which RungeBot is offered.',
    updated: 'Last updated: December 10, 2026',
    intro: 'These terms cover the RungeBot app and this website. By using them, you accept these terms.',
    sections: [
      {
        title: 'License',
        paragraphs: [
          'RungeBot is free. Its code and app are offered under the PolyForm Noncommercial License 1.0.0, which sets what you may do with them.',
        ],
      },
      {
        title: 'No warranty',
        paragraphs: [
          'RungeBot is provided "as is", without warranty of any kind. Its authors are not liable for any damage or loss that comes from using it, including lost data, interrupted streams, or actions taken by your bot.',
        ],
      },
      {
        title: 'Your responsibility',
        paragraphs: [
          'The bot acts with your Twitch accounts and does what you configure. You are responsible for:',
        ],
        items: [
          'The commands, events, timers, lists, overlays, and messages you set up, and what they send to other services.',
          'The AI server you connect and the answers it gives in your chat.',
          'Following the Twitch Terms of Service and Community Guidelines, and the laws that apply to you.',
          'Keeping your computer and the app\'s data folder safe.',
        ],
      },
      {
        title: 'Other services',
        paragraphs: [
          'Twitch, GitHub, AI servers, and any address you call have their own terms, which apply when RungeBot uses them for you.',
        ],
      },
      {
        title: 'Twitch',
        paragraphs: [
          'RungeBot is not affiliated with, sponsored by, or endorsed by Twitch. Twitch is a trademark of Twitch Interactive, Inc.',
        ],
      },
      {
        title: 'Changes',
        paragraphs: [
          'These terms may change. The date at the top shows the last change.',
        ],
      },
    ],
  },
};
