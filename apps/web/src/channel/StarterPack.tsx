import * as Dialog from '@radix-ui/react-dialog';
import { ChevronRight, PackagePlus, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { commandSchema, eventSchema, timerSchema, type CreateCommand } from '@runge-bot/contracts/channels';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { useToast } from '../ui/Toast';
import { trackPanelEvent } from '../telemetry/telemetryClient';
import i18n, { currentLanguage, type Language } from '../i18n';
import { useCurrentChannel } from './currentChannel';
import { channelPath, useChannelQuery, useChannelWrite } from '../content/resources';
import { listListSchema } from '../content/lists/lists';
import { eventListSchema } from '../content/events/events';
import { z } from 'zod';
import { ErrorMessage } from '../ui/messages';
import { LanguageSelect } from '../i18n/LanguageSelect';
import { FirstRunGuide } from './FirstRunGuide';

const commandListSchema = z.array(commandSchema);
const timerListSchema = z.array(timerSchema);
const DISMISSED_KEY = 'runge_bot_starter_pack_dismissed';
const COMPLETED_KEY = 'runge_bot_starter_pack_completed';
const PROMPT_KEY = 'runge_bot_starter_pack_prompted';
const COMMANDS_CREATED_KEY = 'runge_bot_commands_created';

const isPromptHandled = (channelId: string) => {
  try { return localStorage.getItem(`${PROMPT_KEY}:${channelId}`) === '1'; } catch { return false; }
};

type StarterEvent = { key: string; action: string; label: string };

const content = (language: Language, key: string) => (i18n.getFixedT(language) as (key: string) => string)(`starterPack.content.${key}`);
const starterEvents = (language: Language): StarterEvent[] => (['onfollow', 'onsub', 'ongift', 'onbits', 'onraid'] as const).map((key) => ({
  key,
  label: content(language, `events.${key}.label`),
  action: content(language, `events.${key}.action`),
}));

const listCommands = (language: Language, listName: string): CreateCommand[] => {
  const list = `LIST.${listName}.ison`;
  const add = `{addlistitem=(${listName}, {"key":"{USER.username}","value":"{USER.displayName}"})}`;
  const remove = `{removelistitem=(${listName}, {USER.username})}`;
  return [
    { aliases: [content(language, 'list.joinAlias')], description: content(language, 'list.joinDescription'), allowedRoles: ['BASIC'], definition: { response: `{if=({${list}} == true / {if=(${add} == true / ${content(language, 'list.joined')} / ${content(language, 'list.duplicate')})} / ${content(language, 'list.closed')})}` } },
    { aliases: [content(language, 'list.leaveAlias')], description: content(language, 'list.leaveDescription'), allowedRoles: ['BASIC'], definition: { response: `{if=(${remove} == true / ${content(language, 'list.left')} / ${content(language, 'list.absent')})}` } },
  ];
};

const starterCommands = (language: Language, listName: string): CreateCommand[] => {
  const spanish = language === 'es';
  const titleArgument = spanish ? 'titulo' : 'title';
  const gameArgument = spanish ? 'juego' : 'game';
  const gameAliases = spanish ? ['juego', 'categoria'] : ['game', 'category'];
  return [
    ...listCommands(language, listName),
    {
      aliases: ['followage'],
      description: content(language, 'followage.description'),
      allowedRoles: ['BASIC'],
      definition: {
        response: `{if=({USER.isBroadcaster} == true / ${content(language, 'followage.self')} / {if=({ENDPOINT_RESPONSE.data.0.followed_at} == void / ${content(language, 'followage.notFollowing')} / ${content(language, 'followage.response')})})}`,
        request: {
          method: 'GET', url: 'https://api.twitch.tv/helix/channels/followers?broadcaster_id={TWITCH_BROADCASTER_ID}&user_id={USER.id}',
          headers: { Authorization: 'Bearer {TWITCH_USER_ACCESS_TOKEN}', 'Client-Id': '{TWITCH_APP_CLIENT_ID}' },
          error: content(language, 'followage.error'),
        },
      },
    },
    {
      aliases: [spanish ? 'titulo' : 'title'], description: content(language, 'title.description'), allowedRoles: ['MOD'],
      definition: {
        response: content(language, 'title.response'), argumentSeparator: '/',
        request: {
          method: 'PATCH', url: 'https://api.twitch.tv/helix/channels?broadcaster_id={TWITCH_BROADCASTER_ID}',
          headers: { Authorization: 'Bearer {TWITCH_USER_ACCESS_TOKEN}', 'Client-Id': '{TWITCH_APP_CLIENT_ID}' },
          body: { title: `{${titleArgument}}` }, error: content(language, 'title.error'),
        },
      },
    },
    {
      aliases: [spanish ? 'idjuego' : 'gameid'], description: spanish ? 'Busca internamente el ID de una categoría de Twitch.' : 'Looks up a Twitch category ID internally.', isSubcommand: true,
      definition: {
        response: '{ENDPOINT_RESPONSE.data.0.id}',
        request: {
          method: 'GET', url: `https://api.twitch.tv/helix/games?name={${gameArgument}}`,
          headers: { Authorization: 'Bearer {TWITCH_BOT_ACCESS_TOKEN}', 'Client-Id': '{TWITCH_APP_CLIENT_ID}' },
          error: content(language, 'category.lookupError'),
        },
      },
    },
    {
      aliases: gameAliases, description: content(language, 'category.description'), allowedRoles: ['MOD'],
      definition: {
        response: content(language, 'category.response'), argumentSeparator: '/',
        request: {
          method: 'PATCH', url: 'https://api.twitch.tv/helix/channels?broadcaster_id={TWITCH_BROADCASTER_ID}',
          headers: { Authorization: 'Bearer {TWITCH_USER_ACCESS_TOKEN}', 'Client-Id': '{TWITCH_APP_CLIENT_ID}' },
          body: { game_id: `{command=(!${spanish ? 'idjuego' : 'gameid'} {${gameArgument}})}` },
          error: content(language, 'category.error'),
        },
      },
    },
  ];
};

const nameForLanguage = () => ({ list: 'lista' });

const useDismissed = (channelId: string) => {
  const key = `${DISMISSED_KEY}:${channelId}`;
  const completedKey = `${COMPLETED_KEY}:${channelId}`;
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(key) === '1'; } catch { return false; }
  });
  const [completed, setCompleted] = useState(() => {
    try { return localStorage.getItem(completedKey) === '1'; } catch { return false; }
  });
  return {
    dismissed,
    completed,
    dismiss: () => {
      try { localStorage.setItem(key, '1'); } catch { /* The link still reopens setup for this page view. */ }
      setDismissed(true);
    },
    complete: () => {
      try { localStorage.setItem(completedKey, '1'); } catch { /* Completion only needs to last this page view. */ }
      setCompleted(true);
      setDismissed(true);
    },
  };
};

/** A dismissible first-run card and an always-available way to reopen the starter-pack setup. */
export const StarterPackEntry = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const state = useDismissed(String(channel.id));
  const commands = useChannelQuery(channel.id, 'commands', channelPath(channel.id, 'commands'), commandListSchema);
  const events = useChannelQuery(channel.id, 'events', channelPath(channel.id, 'events'), eventListSchema);
  const timers = useChannelQuery(channel.id, 'timers', channelPath(channel.id, 'timers'), timerListSchema);
  const lists = useChannelQuery(channel.id, 'lists', channelPath(channel.id, 'lists'), listListSchema);
  const commandsCreatedKey = `${COMMANDS_CREATED_KEY}:${channel.id}`;
  const [commandsCreated] = useState(() => {
    try { return localStorage.getItem(commandsCreatedKey) === '1'; } catch { return false; }
  });
  const [open, setOpen] = useState(false);
  const [language, setLanguage] = useState<Language>(currentLanguage());
  const [promptHandled, setPromptHandled] = useState(() => isPromptHandled(String(channel.id)));
  const [automatic, setAutomatic] = useState(false);
  useEffect(() => {
    if (!commands.isSuccess || commands.data.length === 0 || commandsCreated) return;
    try { localStorage.setItem(commandsCreatedKey, '1'); } catch { /* Keep this page view up to date without storage. */ }
  }, [commands.isSuccess, commands.data, commandsCreated, commandsCreatedKey]);
  const commandsAlreadyCreated = commandsCreated || (commands.isSuccess && commands.data.length > 0);
  const empty = commands.isSuccess && events.isSuccess && timers.isSuccess && lists.isSuccess
    && commands.data.length === 0 && events.data.length === 0 && timers.data.length === 0 && lists.data.length === 0;
  const starterDataLoaded = commands.isSuccess && events.isSuccess && timers.isSuccess && lists.isSuccess;
  const showFirstRunPrompt = channel.access === 'broadcaster' && empty && !promptHandled && !state.completed;
  const recordPromptDecision = () => {
    try { localStorage.setItem(`${PROMPT_KEY}:${channel.id}`, '1'); } catch { /* The choice lasts for this page view. */ }
    setPromptHandled(true);
  };
  const acceptPrompt = () => {
    recordPromptDecision();
    state.dismiss();
    setAutomatic(true);
    trackPanelEvent('starter_pack_opened', { surface: 'first_run_prompt' });
    setOpen(true);
  };
  const declinePrompt = () => {
    recordPromptDecision();
    state.dismiss();
  };
  if (channel.access !== 'broadcaster') return null;
  return (
    <>
      {!state.dismissed && !state.completed && !commandsAlreadyCreated && (
        <Card className="flex flex-wrap justify-between gap-4 border-accent/35 bg-accent-soft/20">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><PackagePlus aria-hidden /></span>
            <div><h2 className="m-0 text-sm font-semibold text-fg">{t('starterPack.title')}</h2><p className="mt-1 mb-0 text-sm text-fg-muted">{t('starterPack.description')}</p></div>
          </div>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={state.dismiss}>{t('starterPack.later')}</Button>
            <Button variant="primary" size="sm" onClick={() => { setLanguage(currentLanguage()); setAutomatic(false); trackPanelEvent('starter_pack_opened', { surface: 'channel_home' }); setOpen(true); }}>{t('starterPack.start')}<ChevronRight aria-hidden /></Button>
          </div>
        </Card>
      )}
      {state.dismissed && !state.completed && !commandsAlreadyCreated && <Button variant="secondary" size="sm" className="w-fit" onClick={() => { setLanguage(currentLanguage()); setAutomatic(false); trackPanelEvent('starter_pack_opened', { surface: 'channel_home' }); setOpen(true); }}><PackagePlus aria-hidden />{t('starterPack.reopen')}</Button>}
      <FirstRunPackPrompt open={showFirstRunPrompt} language={language} onLanguageChange={setLanguage} onAccept={acceptPrompt} onDecline={declinePrompt} />
      <StarterPackDialog key={`${open}-${language}`} open={open} initialLanguage={language} automatic={automatic} onClose={() => { setAutomatic(false); setOpen(false); }} onComplete={state.complete} />
      <FirstRunGuide channel={channel} readyToShow={starterDataLoaded && !open && (promptHandled || !empty)} />
    </>
  );
};

const FirstRunPackPrompt = ({ open, language, onLanguageChange, onAccept, onDecline }: {
  open: boolean; language: Language; onLanguageChange: (language: Language) => void; onAccept: () => void; onDecline: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) onDecline(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/65 backdrop-blur-sm" style={{ zIndex: 999 }} />
        <Dialog.Content aria-describedby="starter-pack-first-run-description" className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col items-start gap-5 overflow-y-auto rounded-2xl border border-line bg-surface p-6 text-left shadow-pop outline-none" style={{ zIndex: 1000 }}>
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><PackagePlus aria-hidden /></span>
            <div><Dialog.Title className="m-0 text-xl font-bold text-fg">{t('starterPack.firstRunTitle')}</Dialog.Title><Dialog.Description id="starter-pack-first-run-description" className="mt-1 mb-0 text-sm text-fg-muted">{t('starterPack.firstRunDescription')}</Dialog.Description></div>
          </div>
          <div className="flex flex-col gap-2 rounded-xl border border-line bg-bg/50 p-4">
            <p className="m-0 text-sm font-semibold text-fg">{t('starterPack.firstRunIncludesTitle')}</p>
            <p className="m-0 text-xs leading-relaxed text-fg-muted">{t('starterPack.firstRunIncludes')}</p>
          </div>
          <section className="flex w-full flex-col items-start gap-2" aria-labelledby="starter-pack-first-run-language">
            <h3 id="starter-pack-first-run-language" className="m-0 text-sm font-semibold text-fg">{t('starterPack.language')}</h3>
            <p className="m-0 text-xs text-fg-muted">{t('starterPack.firstRunLanguageHint')}</p>
            <LanguageSelect value={language} onValueChange={onLanguageChange} className="w-40" />
          </section>
          <div className="flex w-full flex-wrap justify-start gap-2 border-t border-line pt-4">
            <Button variant="secondary" onClick={onDecline}>{t('starterPack.firstRunNo')}</Button>
            <Button variant="primary" onClick={onAccept}>{t('starterPack.firstRunYes')}<ChevronRight aria-hidden /></Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};

const StarterPackDialog = ({ open, initialLanguage, automatic, onClose, onComplete }: { open: boolean; initialLanguage: Language; automatic: boolean; onClose: () => void; onComplete: () => void }) => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const { showToast } = useToast();
  const [language, setLanguage] = useState<Language>(initialLanguage);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const commands = useChannelQuery(channel.id, 'commands', channelPath(channel.id, 'commands'), commandListSchema);
  const events = useChannelQuery(channel.id, 'events', channelPath(channel.id, 'events'), eventListSchema);
  const lists = useChannelQuery(channel.id, 'lists', channelPath(channel.id, 'lists'), listListSchema);
  const saveCommand = useChannelWrite(channel.id, 'commands', commandSchema);
  const saveEvent = useChannelWrite(channel.id, 'events', eventSchema);
  const saveList = useChannelWrite(channel.id, 'lists');
  const labels = nameForLanguage();
  const localizedEvents = starterEvents(language);
  const commandsToAdd = starterCommands(language, labels.list);

  const hasCommand = (alias: string) => commands.data?.some((command) => command.aliases.some((existing) => existing.toLowerCase() === alias.toLowerCase())) ?? false;
  const hasEvent = (eventKey: string) => events.data?.some((event) => event.sourceType === 'eventsub' && event.eventKey === eventKey && event.action.length > 0) ?? false;
  const hasList = lists.data?.some((list) => list.name.toLowerCase() === labels.list.toLowerCase()) ?? false;
  const ready = commands.isSuccess && events.isSuccess && lists.isSuccess;
  const remainingCommands = commandsToAdd.filter((command) => !hasCommand(command.aliases[0]!));
  const remainingEvents = localizedEvents.filter(({ key }) => !hasEvent(key));
  const remaining = remainingCommands.length + remainingEvents.length + Number(!hasList);

  const apply = async () => {
    if (!ready) return;
    setSaving(true);
    setError('');
    let added = 0;
    try {
      for (const command of remainingCommands) {
        await saveCommand.mutateAsync({ path: channelPath(channel.id, 'commands'), method: 'POST', body: command });
        added += 1;
      }
      for (const event of remainingEvents) {
        await saveEvent.mutateAsync({ path: channelPath(channel.id, 'events', 'eventsub', event.key), method: 'PUT', body: { action: event.action } });
        added += 1;
      }
      if (!hasList) {
        await saveList.mutateAsync({ path: channelPath(channel.id, 'lists', labels.list), method: 'PUT', body: {} });
        added += 1;
      }
      showToast({ tone: 'success', title: added ? t('starterPack.done') : t('starterPack.noChanges') });
      trackPanelEvent('starter_pack_completed', {
        events: true,
        commands: true,
        queue: true,
      });
      onComplete();
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t('starterPack.error'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/65 backdrop-blur-sm" style={{ zIndex: 999 }} />
        <Dialog.Content aria-describedby="starter-pack-description" className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col gap-5 overflow-y-auto rounded-2xl border border-line bg-surface p-6 shadow-pop outline-none" style={{ zIndex: 1000 }}>
          <div className="flex items-start justify-between gap-4">
            <div><Dialog.Title className="m-0 text-xl font-bold text-fg">{automatic ? t('starterPack.firstRunReviewTitle') : t('starterPack.dialogTitle')}</Dialog.Title><Dialog.Description id="starter-pack-description" className="mt-1 mb-0 text-sm text-fg-muted">{automatic ? t('starterPack.firstRunReviewDescription') : t('starterPack.dialogDescription')}</Dialog.Description></div>
            <Dialog.Close asChild><Button variant="ghost" size="iconSm" aria-label={t('common.close')}><X aria-hidden /></Button></Dialog.Close>
          </div>

          <section className="flex flex-col gap-2" aria-labelledby="starter-pack-language">
            <h3 id="starter-pack-language" className="m-0 text-sm font-semibold text-fg">{t('starterPack.language')}</h3>
            <p className="m-0 text-xs text-fg-muted">{t('starterPack.languageHint')}</p>
            <LanguageSelect value={language} onValueChange={setLanguage} className="w-40" />
          </section>

          <div className="grid gap-4 md:grid-cols-2">
            <section aria-labelledby="starter-pack-commands-title" className="rounded-2xl border border-accent/25 bg-accent-soft/10 p-4">
              <div className="mb-3 flex items-center justify-between gap-2"><h3 id="starter-pack-commands-title" className="m-0 text-sm font-semibold text-fg">{t('starterPack.commandsTitle')}</h3></div>
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {commandsToAdd.map((command) => <li key={command.aliases[0]} className="flex items-start gap-2 rounded-lg border border-line bg-surface/80 px-3 py-2.5"><span aria-hidden className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-md bg-accent-soft font-mono text-[10px] font-bold text-accent">!</span><span className="min-w-0"><strong className="block font-mono text-xs text-fg">{command.aliases.map((alias) => `!${alias}`).join(' · ')}</strong><span className="mt-1 block text-xs leading-relaxed text-fg-muted">{command.description}</span></span></li>)}
              </ul>
            </section>
            <section aria-labelledby="starter-pack-events-title" className="rounded-2xl border border-line bg-bg/50 p-4">
              <div className="mb-3 flex items-center justify-between gap-2"><h3 id="starter-pack-events-title" className="m-0 text-sm font-semibold text-fg">{t('starterPack.events.title')}</h3></div>
              <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {localizedEvents.map((event) => <li key={event.key} className="rounded-lg border border-line bg-surface/80 px-3 py-2.5"><strong className="block text-xs text-fg">{event.label}</strong><span className="mt-1 block text-xs leading-relaxed text-fg-muted">{event.action}</span></li>)}
              </ul>
            </section>
          </div>

          <ErrorMessage error={commands.error ?? events.error ?? lists.error} />
          {error && <p role="alert" className="m-0 rounded-lg bg-error-soft px-3 py-2 text-sm text-error">{error}</p>}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <div className="flex gap-2"><Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" disabled={!ready || saving || remaining === 0} onClick={() => void apply()}>{saving ? t('starterPack.applying') : t('starterPack.apply')}</Button></div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
