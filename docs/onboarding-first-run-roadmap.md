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

- `!unirme` / `!join` and `!salir` / `!leave`: add the chatter to or remove them from a named list. Offer localized command names, but explain that command names can be edited independently from response text.
- `!followage` (same in Spanish and English): report the viewer's follow duration using Twitch's follower endpoint and the user's `moderator:read:followers` scope.
- `!titulo` / `!title` and `!juego` / `!game` (with localized `!categoria` / `!category` alias): change the stream title/category. Restrict these to moderators and explain the broadcaster token's `channel:manage:broadcast` permission.
- Keep `!hola` / `!hello` for the manual first-command example, not in the starter pack.

The list pair should include friendly confirmations and handle duplicate joins, attempts to leave when absent, and a closed list. The closed-list response must explain that signups are closed. Include a short customization hint for the list name and its open/closed state.

List every command and event in the preset. Do not use per-item checkboxes: one confirmation adds all listed items, preserving existing matching commands/events and avoiding overwrites. Explain the broadcaster scope needed by moderator-only title/category commands. Keep event replies short and simple; do not copy the more elaborate backup event messages.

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
- Show every command and event in one readable list; no per-item toggles.
- Add simple follow, subscription, gift, bits, and raid replies; a localized queue; `!followage`; and moderator-only stream title/category commands.
- Keep `!hola` / `!hello` for the manual first-command walkthrough.
- Add all listed items from one confirmation, avoid overwriting existing matches on retry, and show a clear success summary.
- Confirm the choice before applying; explain that the bot will post these messages in the selected language.

Delivered starter pack update: one review list with no per-item toggles; one confirmation adds every listed item. Bot-facing preset text is read from the selected i18next locale. The signup list is named `lista` in either locale, and join responses distinguish a closed list, an existing signup, and a successful signup. It includes the single `!followage` command (same alias in Spanish and English), moderator-only `!titulo`/`!title`, and category commands `!juego` / `!categoria` (`!game` / `!category` in English). A hidden category lookup subcommand remains because changing category requires looking up its Twitch ID before the channel update; it is not shown as a separate preset item. `!hola` / `!hello` stays in the manual tutorial. The five event messages are short welcomes/thanks; reapplying preserves existing matching data. Signup controls use the list status to distinguish open from closed. Username setup now explicitly says this is the control panel username, not the bot/chat identity.

First-run entry follow-up: once a broadcaster channel has loaded commands, events, timers, and lists and all four are empty, the dashboard asks whether to review the starter pack, even before the bot is connected/ready. The prompt explains its contents and lets the user choose English or Spanish. Accepting opens the review; nothing is saved until the user confirms there. Declining is remembered per channel, and the pack can still be reopened from the dashboard. The prompt waits for all four queries to succeed and does not count overlay configuration in this iteration. The dashboard remounts the entry state when switching channels.

Invalid channel deep links now redirect to the first channel assigned to the signed-in account; if there are no assigned channels, the existing not-found message remains so the user can continue setup.

`!followage` uses the existing Twitch `moderator:read:followers` broadcaster scope and the `compareDate` template helper; the helper now accepts an optional `en` third argument for localized duration units. Twitch authorization failures report the HTTP status and name the required scope instead of claiming the viewer is not following. Every Twitch request in the starter pack explicitly sets `Authorization: Bearer {TWITCH_USER_ACCESS_TOKEN}` or `Bearer {TWITCH_BOT_ACCESS_TOKEN}` as required. The title/category commands use `channel:manage:broadcast` and are moderator-only. They change title/category; they do not display current values.

First-run follow-up polish: the preset language uses the shared language select without changing the panel's language. Its automatic prompt is left-aligned, and “Later” is a standard secondary button. Completing the preset hides its home entry for that channel. The shared bot login form displays a highlighted reminder that the bot's Twitch account must be a channel moderator; this appears during initial setup and when changing the bot.

**Exit criteria:** the full listed preset is reviewable, bilingual, batch-applied, and preserves existing matching items. Read-only stream-information commands remain follow-up work.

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

Delivered in Part 5: starter-pack opens and completion are tracked, along with recipe-group/card opens and setup-step opens and the first-command guide's open, complete, and skip outcomes. These fixed events go through the panel's existing opt-in telemetry; no extra collection starts for users who did not opt in. They contain only catalog groups/topics, catalog recipe IDs, fixed group names, and boolean choices, not channel names, command names, event text, list names, or chat data. Recipe action links record intent to view copyable setup steps, not proof that the user completed them. The existing timer rotation and overlay alert recipes are surfaced in their respective panels; the overlay recipes now link directly to the documented OBS browser-source setup.

**Exit criteria:** met for privacy-conscious funnel signals and contextual timer/overlay recipes. Review event trends in the existing PostHog project after enough opted-in use has accumulated; no in-app dashboard is added.

## Open product decisions

- Should event examples be checked by default while commands/lists remain individually selectable?
- Should `!join` and `!leave` coexist with localized aliases, or should the chosen language determine the default names?
- Which current template variables and built-ins support follow age, category, title, subscription variants, bit amounts, raid size, and list state without extra setup?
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
