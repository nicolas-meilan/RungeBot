import type { APIRoute } from 'astro';
import { ABOUT } from '@panel/about';
import { getMessages, guideUrl, pageUrl } from '../i18n';
import { RELEASES_URL } from '../links';

/** llms.txt (llmstxt.org): what RungeBot is, for AI assistants, with links to the pages that say more. */
export const GET: APIRoute = ({ site }) => {
  const en = getMessages('en');
  const absolute = (path: string): string => new URL(path, site).href;
  const features = en.home.features;
  const text = `# ${ABOUT.name}

> ${en.meta.description}

${ABOUT.name} is a chat bot for Twitch with its own OBS overlay, in one desktop app for Windows (Ubuntu and macOS are coming, and a web panel that runs the bot in the cloud). It is free for streamers, with its source code on GitHub, and it works in English and Spanish.

## What it does

- ${features.commands.title}: ${features.commands.text}
- ${features.events.title}: ${features.events.text}
- ${features.botName.title}: ${features.botName.text}
- ${features.lists.title}: ${features.lists.text}
- ${features.overlay.title}: ${features.overlay.text}
- ${features.ai.title}: ${features.ai.text}

## How it compares

Like other Twitch chat bots, it has commands, timers, and giveaways. Unlike them, it also has OBS alerts for events and for any chat command, your own AI in the chat, and an export of the whole channel to one file. Alert apps with a bot can play alerts for events, but alerts from commands are limited there.

## Links

- [Home](${absolute(pageUrl('en', ''))}): features, comparison, and questions
- [Home in Spanish](${absolute(pageUrl('es', ''))})
- [Download](${RELEASES_URL}): the latest release for Windows
- [User guide](${absolute(guideUrl('en'))}): every screen of the panel, with examples
- [AI configuration guide](${absolute(`${guideUrl('en').replace(/start\/$/, '')}ai.md`)}): instructions for agents helping create RungeBot commands and settings; paste this URL into an agent chat
- [Source code](${ABOUT.repositoryUrl})
- [Discord community](${ABOUT.discordUrl})
- [Privacy](${absolute(pageUrl('en', 'privacy'))})
- [Terms](${absolute(pageUrl('en', 'terms'))})
`;
  return new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
