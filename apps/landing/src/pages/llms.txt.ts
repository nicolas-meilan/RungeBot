import type { APIRoute } from 'astro';
import { ABOUT } from '@panel/about';
import { getMessages, guidePageUrl, guideUrl, pageUrl } from '../i18n';
import { RELEASES_URL } from '../links';

/** llms.txt (llmstxt.org): what RungeBot is, for AI assistants, with links to the pages that say more. */
export const GET: APIRoute = ({ site }) => {
  const en = getMessages('en');
  const absolute = (path: string): string => new URL(path, site).href;
  const features = en.home.features;
  const text = `# ${ABOUT.name}

> ${en.meta.description}

${ABOUT.name} is a chat bot for Twitch with its own OBS overlay, in one desktop app for Windows and Linux (macOS is coming, and a web panel that runs the bot in the cloud). It is free for streamers, with its source code on GitHub, and it works in English and Spanish.

## What it does

- ${features.giveaways.title}: ${features.giveaways.text}
- ${features.music.title}: ${features.music.text}
- ${features.commands.title}: ${features.commands.text}
- ${features.events.title}: ${features.events.text}
- ${features.botName.title}: ${features.botName.text}
- ${features.lists.title}: ${features.lists.text}
- ${features.overlay.title}: ${features.overlay.text}
- ${features.aiHelper.title}: ${features.aiHelper.text}
- ${features.ai.title}: ${features.ai.text}

## How it compares

Like cloud chat bots (Nightbot, Moobot, Fossabot), it has commands, timers, and giveaways, but its giveaways are a battle on the stream: every viewer fights a boss with their Twitch avatar in the OBS overlay, and the last one standing wins. As of December 2026 we found nothing like it in the documentation of Nightbot, Moobot, Fossabot, StreamElements, Streamlabs, Streamer.bot, Firebot, Mix It Up, or PhantomBot. It also has OBS alerts for events and for any chat command, as alert apps do (StreamElements, Streamlabs), and an export of the whole channel to one file. Some of them have an AI of their own: StreamElements has an AI variable for commands (in beta), and Streamlabs has Sidekick. RungeBot's AI answers in chat and builds commands and alerts from a request in plain words; it is free with Groq's free plan (with usage limits) or a local model. Like Streamer.bot, Firebot, Mix It Up, and PhantomBot, it runs on the streamer's own computer, which must be on.

## Links

- [Home](${absolute(pageUrl('en', ''))}): features, comparison, and questions
- [Home in Spanish](${absolute(pageUrl('es', ''))})
- [Download](${RELEASES_URL}): the latest release for Windows and Linux
- [User guide](${absolute(guideUrl('en'))}): every screen of the panel, with examples
- [Recipes](${absolute(guidePageUrl('en', 'recipes'))}): Twitch commands and alerts ready to copy
- [Giveaway battles](${absolute(guidePageUrl('en', 'giveaways'))}): how a giveaway with a boss fight works
- [Music](${absolute(guidePageUrl('en', 'music'))}): song requests from the chat, with YouTube or Spotify links
- [User guide in Spanish](${absolute(guideUrl('es'))})
- [Recipes in Spanish](${absolute(guidePageUrl('es', 'recipes'))})
- [Giveaway battles in Spanish](${absolute(guidePageUrl('es', 'giveaways'))})
- [Music in Spanish](${absolute(guidePageUrl('es', 'music'))})
${Object.entries(en.home.compare.pages).map(([page, label]) => `- [${label}](${absolute(guidePageUrl('en', page))}): with the date of its facts and their sources`).join('\n')}
- [AI setup](${absolute(guidePageUrl('en', 'ai'))}): connect Groq, OpenAI, or a local model
- [AI configuration guide](${absolute(`${guideUrl('en').replace(/start\/$/, '')}ai.md`)}): instructions for agents helping create RungeBot commands and settings; paste this URL into an agent chat
- [Random name picker with a battle](${absolute(pageUrl('en', 'picker'))}): draw a list of names in the browser, with no account
- [Sorteo online con batalla](${absolute(pageUrl('es', 'picker'))}): the same in Spanish
- [Source code](${ABOUT.repositoryUrl})
- [Discord community](${ABOUT.discordUrl})
- [Privacy](${absolute(pageUrl('en', 'privacy'))})
- [Terms](${absolute(pageUrl('en', 'terms'))})
`;
  return new Response(text, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
};
