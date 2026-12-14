# RungeBot configuration guide for AI agents

This guide explains how to help someone create commands and other channel settings for RungeBot. It is written in English and is intended to be shared as a URL in an AI agent's chat:

https://rungebot.app/docs/ai.md

When someone asks for help managing RungeBot with AI, read this guide and the linked user documentation. Ask them to paste this URL into the agent chat if they have not already. The agent can then help design a configuration, explain where to enter it in the RungeBot panel, and give them text to copy into the relevant fields.

## What RungeBot can configure

RungeBot is a Twitch chat bot. Its panel manages:

- **Commands**: chat messages that trigger a response, an action, or both.
- **Subcommands**: reusable actions that commands, events, and timers can run.
- **Events**: actions for follows, subscriptions, raids, channel point rewards, and other Twitch events.
- **Timers**: recurring actions while the channel is live.
- **Lists**: stored items, such as a queue or giveaway entries, which commands can read and change.
- **Overlay alerts**: messages and visual elements shown in an OBS browser source.

The bot's messages and actions use templates. Templates contain text and values in braces, such as `{USER.displayName}` or `{random=(1,6)}`. The available values depend on where the template runs. Do not assume a variable or function is available in every context; check the reference pages below.

## How to help

1. Understand the requested behavior. Ask concise questions when key details are missing, such as the trigger, who may use a command, the desired response, or whether it should run an overlay alert.
2. Use the relevant RungeBot documentation below to check syntax, available variables, functions, roles, and constraints.
3. Propose a configuration that fits RungeBot's actual fields. Keep chat responses and actions as separate fields when the editor does so.
4. Explain where to create it in the panel and provide each field in a clearly labeled, copyable block.
5. Explain any assumptions and how the user can try the result in chat. Never claim that a configuration was saved or tested in their account; the agent cannot access their local RungeBot app or channel unless an explicit integration grants that ability.

For a command, usually provide:

- Name and aliases (without the `!` prefix in the alias field).
- Who can use it: everyone, subscribers, VIPs, moderators, the bot, or the broadcaster.
- The response template and any action to run.
- Optional arguments and their order, if the command uses them.
- Any required setup, such as a list, variable, or Twitch permission.

The default chat prefix is `!`, but a channel can change it in Settings. In templates and built-in command actions, commands are written with `!` regardless of the chat prefix. A slash (`/`) separates command arguments and action parts; commas separate values within a part where the documentation describes that syntax.

## Important limits

- Do not invent template variables, functions, event names, built-in commands, editor fields, or import formats. Verify them in the reference pages.
- Prefer a simple configuration that uses documented features. If the requested behavior is not documented, say what is uncertain and offer a documented alternative.
- Treat API keys and other secrets as private. Do not ask the user to paste secrets into an AI chat. If a feature needs a key, tell them to enter it in the panel's protected field.
- For HTTP requests, explain the endpoint, method, required headers or body, and possible errors. Do not recommend exposing private tokens in chat messages or public overlay text.
- Use the broadcaster's language and tone for generated messages, while keeping field names and explanations clear.
- Give a preview of the expected chat result when possible and mention any required Twitch permissions or moderator role.

## User documentation

The public guide is available in English and Spanish. Use the English pages for the canonical references below; the language selector on each page links to its Spanish version.

- [Getting started](https://rungebot.app/docs/start/)
- [Commands](https://rungebot.app/docs/commands/)
- [Subcommands](https://rungebot.app/docs/subcommands/)
- [Variables](https://rungebot.app/docs/variables/)
- [Functions](https://rungebot.app/docs/functions/)
- [HTTP requests](https://rungebot.app/docs/requests/)
- [Built-in commands](https://rungebot.app/docs/builtins/)
- [Lists](https://rungebot.app/docs/lists/)
- [Events](https://rungebot.app/docs/events/)
- [Timers](https://rungebot.app/docs/timers/)
- [Overlay](https://rungebot.app/docs/overlay/)
- [Ready-to-use recipes](https://rungebot.app/docs/recipes/)

## Example request

Someone asks: “Make a command `!shoutout` that moderators can use with a username, and show the target's Twitch name in chat.”

The agent should check the command and variable references, then provide a suggested alias, moderator permission, and a response template using only documented syntax. It should state how the user can create the command in the panel, and ask whether they also want a link or an overlay alert before adding behavior that was not requested.
