# First-run onboarding roadmap

## Problem

A first-time RungeBot user opens a capable but empty panel. The user has to know what a command, event, overlay, timer, or list is before the app gives them a useful next step. This roadmap proposes a welcoming first-run setup and help that stays close to the work area.

## Product direction

- Give the user a working starting point in a few deliberate choices, with a preview before anything is added.
- Keep the language of the app separate from the language of messages the bot sends to chat.
- Make recipes discoverable from the relevant screen, with examples that can be adapted or installed.
- Teach by helping the user create a real first command, then let them dismiss or revisit the guide.
- Make starter content understandable, editable, and safe to remove.

## Language behavior and preset choice

The current panel initializes i18next from a saved browser choice, then `navigator` language detection, with English as its fallback. Electron's main process reads `app.getLocale()` for native desktop messages. The loading page reads Chromium's `navigator.language`. On an English Windows installation these normally resolve to an English locale (`en-US` or similar), so the existing desktop strings are English; Spanish locales select Spanish. A previous saved panel choice takes precedence in the panel.

The preset wizard should treat these as two distinct choices:

1. **Panel language**: continue using the existing saved preference/browser detection behavior.
2. **Preset content language**: choose English or Spanish for the messages the bot will send in chat. Suggest the panel language initially, but show the choice and allow switching before creating anything. Do not infer a streamer's audience language from the operating system, and do not silently default chat messages to Spanish.

For a broadcaster opening a channel with no configured commands, events, timers, or lists, show a one-time first-run prompt on the channel dashboard. Do not wait for the bot connection/readiness step: setup is one of the reasons a new channel is empty. Offer the panel language as the initial suggestion plus an explicit English/Spanish choice, and give clear **Yes, review it** / **No, maybe later** choices. Yes opens the existing preset review with its basic groups selected; nothing is written until the user reviews and confirms. No records the choice for that channel, while the existing starter-pack entry remains available to reopen it. Do not show this prompt to moderators/viewers, while the resource queries are still loading, or when any of those resources already has content. Overlay setup is deliberately outside this emptiness check for this iteration.

Persist the choice for the setup flow so returning users can see which language they selected. If a preset has already been added, offer an explicit way to add the other language; do not silently duplicate commands or events.

## Proposed starter pack

Show a preview and allow the user to include or skip each group. The first-run flow should produce useful defaults without locking the user into them.

### Events

- Follow: welcome the new follower.
- Subscription: thank a new subscriber; include a distinct gift-subscription response where supported by the event model.
- Bits: thank the viewer and include the amount.
- Raid: welcome the raiders and include the incoming party size.

Each message should be short, friendly, editable, and localized with the chosen preset language. Keep dynamic values visible in the preview so the user can see what the bot will substitute.

### Commands

- `!hola` / `!hello`: greet the chatter who used the command.
- `!unirme` / `!join` and `!salir` / `!leave`: add the chatter to or remove them from a named list. Offer localized command names, but explain that command names can be edited independently from response text.
- Optional `!titulo` / `!title` and `!juego` / `!game`: change the stream title/category. Keep these unchecked by default, restrict them to moderators, and explain that they need the broadcaster token's `channel:manage:broadcast` permission.
- `!followage` and read-only stream information are follow-up commands; do not seed them until the bot can fetch the needed data and format follow duration reliably.

The list pair should include friendly confirmations and handle duplicate joins, attempts to leave when absent, and a closed list. The closed-list response must explain that signups are closed. Include a short customization hint for the list name and its open/closed state.

Do not promise a command in the starter pack if it requires permissions, data, or a setup step that has not been completed. Show a requirement in the preview and let the user skip it. Commands that change the stream title/category must stay an optional action behind a clear broadcaster/moderator permission check, not an enabled-by-default viewer command.

## Work plan

The work is split into reviewable parts. Each part should land as its own commit on `docs/onboarding-first-run-roadmap`.

### Part 1 — First-run map and empty states (complete)

- Before Twitch is connected, keep the setup page focused on connecting the channel and bot, with a route to basic recipes for users who want to explore first.
- Once the channel is ready, make basic recipes reachable from the channel home.
- Add a contextual recipe entry point to Commands, Events, Overlay, Timers, and Lists. Each entry point opens the matching section of the existing recipe guide.
- Add a recipe action to relevant empty states while keeping the page's primary creation action.
- Offer the starter-pack wizard from a dismissible channel-home card rather than blocking the first visit. Keep a way to reopen it from channel home after dismissal; Part 2 will implement the card and wizard.

Delivered in Part 1: `RecipeLink` opens the existing recipe guide in a new tab at the matching section. Setup and channel home link to basics; Commands, Events, Overlay, Timers, and Lists link to their relevant groups. Command, event reward, timer, and list empty states provide a recipe action; the command creation action remains available.

**Exit criteria:** met for recipe discovery. The starter-pack invitation is a Part 2 follow-up and will be dismissible/reopenable from channel home.

### Part 2 — Previewable bilingual starter pack (complete)

- Design an onboarding wizard with a visible English/Spanish content-language selector and a detected-language suggestion.
- Let users preview and select event, command, and list groups before applying them.
- Add the follow, subscription, bits, raid, greeting, and list-command examples using supported variables and current permissions.
- Offer stream title/category changes as an optional, unchecked group that explains its moderator role and Twitch permission requirement.
- Apply selected items as editable records, avoid duplicates on retry, and provide a clear success summary with links to each created item.
- Confirm the choice before applying; explain that the bot will post these messages in the selected language.

Delivered in Part 2: the channel home has a dismissible starter-pack card and a reopen action. The dialog suggests the panel language but lets the user choose English or Spanish for chat output. It previews and selectively applies localized follow/sub/gift/bits/raid messages, a greeting command, and a queue with join/leave commands. Existing event actions, aliases, and a same-named list are left untouched. Optional `!title`/`!game` (Spanish `!titulo`/`!juego`) controls are off by default, moderator-only, and explain the required Twitch permission. Reapplying skips matching items; partial failures can be retried.

First-run entry follow-up: once a broadcaster channel has loaded commands, events, timers, and lists and all four are empty, the dashboard asks whether to review the starter pack, even before the bot is connected/ready. The prompt explains its contents and lets the user choose English or Spanish. Accepting opens the review with the basic groups selected; nothing is saved until the user confirms there. Declining is remembered per channel, and the pack can still be reopened from the dashboard. The prompt waits for all four queries to succeed and does not count overlay configuration in this iteration. The dashboard remounts the entry state when switching channels.

Invalid channel deep links now redirect to the first channel assigned to the signed-in account; if there are no assigned channels, the existing not-found message remains so the user can continue setup.

`!followage` is not included yet: the current command template has no follow-age data or duration formatting. Add it only after its Twitch API scopes and implementation are verified. The optional stream controls change title/category; they do not display the current values.

**Exit criteria:** met for the supported starter pack. The follow-age and read-only stream-information commands remain explicit follow-up work, not seeded as unsupported commands.

### Part 3 — Recipes as in-app actions (complete)

- Promote recipes in each relevant section as cards with an outcome, estimated effort, and “Preview” / “Use recipe” actions.
- Start with practical recipes: welcome new followers, thank subscribers/bits/raids, create a greeting command, create a signup list, and show stream information.
- Keep the documentation recipe as the explanation and source of truth; the app recipe should take the user to a prefilled editor or guided configuration.
- Add search or category filters once there are enough recipes to need them.

Delivered in Part 3: Commands, Events, Overlay, Timers, and Lists show up to two relevant cards that reuse the tested recipe catalog. Each card shows its outcome, a rough time estimate based on its setup steps, and links to preview the sample conversation or open the copyable setup steps. The full matching recipe group remains one click away. On Overlay, the spotlight sits inside the workspace's second column so it does not take a full-width row above the editor. No search/filter is needed for the two visible cards per section.

**Exit criteria:** met. Each card explains what it creates and leads to copyable steps the user can review and adapt before saving.

### Part 4 — Guided first command (complete)

- After setup or when the user enters an empty Commands page, offer a short optional walkthrough to create `!hola` or `!hello`.
- Guide the user to the “New command” action, then explain only the fields required for a simple text command.
- Prefill a response that greets the chatter who invoked it, using the correct template variable. Let the user edit before saving.
- Use a spotlight/coach mark with a dimmed backdrop, a visible next/back/skip path, and keyboard/focus support. Avoid a blocking full-screen tutorial.
- After saving, show the command and a clear way to test or edit it.

Delivered in Part 4: when a user chooses to create their first item manually, Commands, Events, Timers, and Lists open a short optional spotlight guide. A successful manual save marks that resource as created on this installation; importing records does not mark it. The command guide preloads `!hola` / `!hello` and a localized `{USER.displayName}` greeting. First event actions start with an editable localized greeting to the event user; first timers start with an editable greeting to chat, since timers have no viewer who triggered them. Back, next, and skip/finish are keyboard-operable buttons, and the backdrop does not block the form. Overlay onboarding is deferred.

**Exit criteria:** met for the walkthrough and replay path. Manual visual review at narrow viewport sizes remains useful before release.

### Part 5 — Learn and improve (complete)

- Track privacy-conscious, aggregate funnel outcomes: onboarding opened, groups selected, setup completed, recipe opened/used, walkthrough completed/skipped. Use existing opt-in panel telemetry and fixed event/property names only; never send chat text, command names, recipe/user-entered text, or channel names.
- Review where new users stop and prioritize improvements based on observed friction.
- Add optional recipes for timers and overlays, ensuring examples explain external setup such as OBS browser sources.

Delivered in Part 5: starter-pack opens, group toggles and completion are tracked, along with recipe-group/card opens and setup-step opens and the first-command guide's open, complete, and skip outcomes. These fixed events go through the panel's existing opt-in telemetry; no extra collection starts for users who did not opt in. They contain only catalog groups/topics, catalog recipe IDs, fixed group names, and boolean choices, not channel names, command names, event text, list names, or chat data. Recipe action links record intent to view copyable setup steps, not proof that the user completed them. The existing timer rotation and overlay alert recipes are surfaced in their respective panels; the overlay recipes now link directly to the documented OBS browser-source setup.

**Exit criteria:** met for privacy-conscious funnel signals and contextual timer/overlay recipes. Review event trends in the existing PostHog project after enough opted-in use has accumulated; no in-app dashboard is added.

## Open product decisions

- Should event examples be checked by default while commands/lists remain individually selectable?
- Should `!join` and `!leave` coexist with localized aliases, or should the chosen language determine the default names?
- Which current template variables and built-ins support follow age, category, title, subscription variants, bit amounts, raid size, and list state without extra setup?
- What additional Twitch permission, request chaining, and duration formatting would make `!followage` accurate for each chatter?
- How should a user reset, update, or add a second starter pack without overwriting edits?
- What is the smallest useful recipe set for Overlay and Timers, where a useful example may require OBS or external assets?

## Suggested rollout

1. Complete Part 1 and verify contextual links and empty states.
2. Implement Part 2 with a preview, explicit content-language choice, and idempotent apply behavior.
3. Implement Part 3 as reviewable in-app recipes.
4. Implement Part 4 as an optional, accessible `!hola` / `!hello` walkthrough.
5. Implement Part 5 after the earlier parts have produced a usable flow.

## Temporary planning artifacts

The roadmap and SVG previews in this branch are planning artifacts. After all parts are implemented and the work is integrated, remove `docs/onboarding-first-run-roadmap.md` and both files under `docs/previews/` in a cleanup commit. Keep durable user-facing documentation for shipped features in the regular product docs.

## Visual previews

- [First-run setup and language choice](previews/onboarding-first-run.svg)
- [Contextual recipes and first-command guide](previews/onboarding-contextual-help.svg)
