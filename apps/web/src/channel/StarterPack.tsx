import * as Dialog from '@radix-ui/react-dialog';
import { Check, ChevronRight, PackagePlus, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { commandSchema, eventSchema, timerSchema, type CreateCommand } from '@runge-bot/contracts/channels';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { useToast } from '../ui/Toast';
import { trackPanelEvent } from '../telemetry/telemetryClient';
import { currentLanguage, type Language } from '../i18n';
import { useCurrentChannel } from './currentChannel';
import { channelPath, useChannelQuery, useChannelWrite } from '../content/resources';
import { listListSchema } from '../content/lists/lists';
import { eventListSchema } from '../content/events/events';
import { z } from 'zod';
import { ErrorMessage } from '../ui/messages';

const commandListSchema = z.array(commandSchema);
const timerListSchema = z.array(timerSchema);
const DISMISSED_KEY = 'runge_bot_starter_pack_dismissed';
const PROMPT_KEY = 'runge_bot_starter_pack_prompted';

const isPromptHandled = (channelId: string) => {
  try { return localStorage.getItem(`${PROMPT_KEY}:${channelId}`) === '1'; } catch { return false; }
};

type StarterEvent = { key: string; action: string; label: string };

const starterEvents = (language: Language): StarterEvent[] => language === 'es'
  ? [
    { key: 'onfollow', label: 'Follow', action: '¡Gracias por el follow, {DATA.user_name}! 💜' },
    { key: 'onsub', label: 'Suscripción', action: '🎉 ¡{DATA.user_name} se suscribió con tier {math=({DATA.tier} / 1000)}! Bienvenido a la familia' },
    { key: 'ongift', label: 'Regalo de suscripción', action: '🎁 {if=({DATA.is_anonymous} == true / Alguien anónimo / {DATA.user_name})} regaló {DATA.total} subs. ¡Gracias!' },
    { key: 'onbits', label: 'Bits', action: '💎 {DATA.user_name} tiró {DATA.bits} bits: {MESSAGE}' },
    { key: 'onraid', label: 'Raid', action: '🚀 ¡Raid de {DATA.from_broadcaster_user_name} con {DATA.viewers} personas! Vayan a seguirlo: twitch.tv/{DATA.from_broadcaster_user_login}' },
  ]
  : [
    { key: 'onfollow', label: 'Follow', action: 'Thanks for the follow, {DATA.user_name}! 💜' },
    { key: 'onsub', label: 'Subscription', action: '🎉 {DATA.user_name} subscribed at tier {math=({DATA.tier} / 1000)}! Welcome to the family' },
    { key: 'ongift', label: 'Gift subscription', action: '🎁 {if=({DATA.is_anonymous} == true / Someone anonymous / {DATA.user_name})} gifted {DATA.total} subs. Thank you!' },
    { key: 'onbits', label: 'Bits', action: '💎 {DATA.user_name} cheered {DATA.bits} bits: {MESSAGE}' },
    { key: 'onraid', label: 'Raid', action: '🚀 Raid from {DATA.from_broadcaster_user_name} with {DATA.viewers} people! Go follow them: twitch.tv/{DATA.from_broadcaster_user_login}' },
  ];

const greetingCommand = (language: Language): CreateCommand => ({
  aliases: [language === 'es' ? 'hola' : 'hello'],
  description: language === 'es' ? 'Saluda a quien usa el comando.' : 'Greets whoever uses the command.',
  allowedRoles: ['BASIC'],
  definition: { response: language === 'es' ? '¡Hola, {USER.displayName}! Qué bueno verte por aquí 💜' : 'Hi, {USER.displayName}! Great to see you here 💜' },
});

const listCommands = (language: Language, listName: string): CreateCommand[] => language === 'es'
  ? [
    { aliases: ['unirme'], description: 'Te anota en la cola.', allowedRoles: ['BASIC'], definition: { response: `{if=({addlistitem=(${listName}, {"key":"{USER.username}","value":"{USER.displayName}"})} == true / ✅ {USER.displayName} se sumó a la cola / {USER.displayName}, ya estás en la cola o está cerrada)}` } },
    { aliases: ['salir'], description: 'Te saca de la cola.', allowedRoles: ['BASIC'], definition: { response: `{if=({removelistitem=(${listName}, {USER.username})} == true / {USER.displayName} salió de la cola / {USER.displayName}, no estabas en la cola)}` } },
  ]
  : [
    { aliases: ['join'], description: 'Adds you to the queue.', allowedRoles: ['BASIC'], definition: { response: `{if=({addlistitem=(${listName}, {"key":"{USER.username}","value":"{USER.displayName}"})} == true / ✅ {USER.displayName} joined the queue / {USER.displayName}, you are already in the queue or it is closed)}` } },
    { aliases: ['leave'], description: 'Takes you out of the queue.', allowedRoles: ['BASIC'], definition: { response: `{if=({removelistitem=(${listName}, {USER.username})} == true / {USER.displayName} left the queue / {USER.displayName}, you were not in the queue)}` } },
  ];

const streamCommands = (language: Language): CreateCommand[] => language === 'es'
  ? [
    {
      aliases: ['titulo'], description: 'Cambia el título del stream (solo moderadores).', allowedRoles: ['MOD'],
      definition: {
        response: '✏️ Título nuevo: {titulo}', argumentSeparator: '/',
        request: {
          method: 'PATCH', url: 'https://api.twitch.tv/helix/channels?broadcaster_id={TWITCH_BROADCASTER_ID}',
          headers: { Authorization: '{TWITCH_USER_ACCESS_TOKEN}', 'Client-Id': '{TWITCH_APP_CLIENT_ID}' },
          body: { title: '{titulo}' }, error: 'No pude cambiar el título (error {ENDPOINT_ERROR.status})',
        },
      },
    },
    {
      aliases: ['idjuego'], description: 'Busca el ID de una categoría de Twitch.', allowedRoles: ['MOD'], isSubcommand: true,
      definition: {
        response: '{ENDPOINT_RESPONSE.data.0.id}',
        request: {
          method: 'GET', url: 'https://api.twitch.tv/helix/games?name={juego}',
          headers: { Authorization: '{TWITCH_BOT_ACCESS_TOKEN}', 'Client-Id': '{TWITCH_APP_CLIENT_ID}' }, error: 'No encontré la categoría {juego}',
        },
      },
    },
    {
      aliases: ['juego'], description: 'Cambia la categoría del stream (solo moderadores).', allowedRoles: ['MOD'],
      definition: {
        response: '🎮 Categoría nueva: {juego}', argumentSeparator: '/',
        request: {
          method: 'PATCH', url: 'https://api.twitch.tv/helix/channels?broadcaster_id={TWITCH_BROADCASTER_ID}',
          headers: { Authorization: '{TWITCH_USER_ACCESS_TOKEN}', 'Client-Id': '{TWITCH_APP_CLIENT_ID}' },
          body: { game_id: '{command=(!idjuego {juego})}' }, error: 'No pude cambiar la categoría (error {ENDPOINT_ERROR.status})',
        },
      },
    },
  ]
  : [
    {
      aliases: ['title'], description: 'Changes the stream title (moderators only).', allowedRoles: ['MOD'],
      definition: {
        response: '✏️ New title: {title}', argumentSeparator: '/',
        request: {
          method: 'PATCH', url: 'https://api.twitch.tv/helix/channels?broadcaster_id={TWITCH_BROADCASTER_ID}',
          headers: { Authorization: '{TWITCH_USER_ACCESS_TOKEN}', 'Client-Id': '{TWITCH_APP_CLIENT_ID}' },
          body: { title: '{title}' }, error: 'Could not change the title (error {ENDPOINT_ERROR.status})',
        },
      },
    },
    {
      aliases: ['gameid'], description: 'Looks up a Twitch category ID.', allowedRoles: ['MOD'], isSubcommand: true,
      definition: {
        response: '{ENDPOINT_RESPONSE.data.0.id}',
        request: {
          method: 'GET', url: 'https://api.twitch.tv/helix/games?name={game}',
          headers: { Authorization: '{TWITCH_BOT_ACCESS_TOKEN}', 'Client-Id': '{TWITCH_APP_CLIENT_ID}' }, error: 'Could not find the category {game}',
        },
      },
    },
    {
      aliases: ['game'], description: 'Changes the stream category (moderators only).', allowedRoles: ['MOD'],
      definition: {
        response: '🎮 New category: {game}', argumentSeparator: '/',
        request: {
          method: 'PATCH', url: 'https://api.twitch.tv/helix/channels?broadcaster_id={TWITCH_BROADCASTER_ID}',
          headers: { Authorization: '{TWITCH_USER_ACCESS_TOKEN}', 'Client-Id': '{TWITCH_APP_CLIENT_ID}' },
          body: { game_id: '{command=(!gameid {game})}' }, error: 'Could not change the category (error {ENDPOINT_ERROR.status})',
        },
      },
    },
  ];

const nameForLanguage = (language: Language) => language === 'es'
  ? { list: 'cola', display: '!unirme / !salir' }
  : { list: 'queue', display: '!join / !leave' };

const useDismissed = (channelId: string) => {
  const key = `${DISMISSED_KEY}:${channelId}`;
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(key) === '1'; } catch { return false; }
  });
  return {
    dismissed,
    dismiss: () => {
      try { localStorage.setItem(key, '1'); } catch { /* The link still reopens setup for this page view. */ }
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
  const [open, setOpen] = useState(false);
  const [language, setLanguage] = useState<Language>(currentLanguage());
  const [promptHandled, setPromptHandled] = useState(() => isPromptHandled(String(channel.id)));
  const [automatic, setAutomatic] = useState(false);
  const empty = commands.isSuccess && events.isSuccess && timers.isSuccess && lists.isSuccess
    && commands.data.length === 0 && events.data.length === 0 && timers.data.length === 0 && lists.data.length === 0;
  const showFirstRunPrompt = channel.access === 'broadcaster' && channel.ready && empty && !promptHandled;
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
  if (channel.access !== 'broadcaster' || !channel.ready) return null;
  return (
    <>
      {!state.dismissed && (
        <Card className="flex flex-wrap items-center justify-between gap-4 border-accent/35 bg-accent-soft/20">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><PackagePlus aria-hidden /></span>
            <div><h2 className="m-0 text-sm font-semibold text-fg">{t('starterPack.title')}</h2><p className="mt-1 mb-0 text-sm text-fg-muted">{t('starterPack.description')}</p></div>
          </div>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={state.dismiss}>{t('starterPack.later')}</Button>
            <Button variant="primary" size="sm" onClick={() => { setLanguage(currentLanguage()); setAutomatic(false); trackPanelEvent('starter_pack_opened', { surface: 'channel_home' }); setOpen(true); }}>{t('starterPack.start')}<ChevronRight aria-hidden /></Button>
          </div>
        </Card>
      )}
      {state.dismissed && <Button variant="secondary" size="sm" className="w-fit" onClick={() => { setLanguage(currentLanguage()); setAutomatic(false); trackPanelEvent('starter_pack_opened', { surface: 'channel_home' }); setOpen(true); }}><PackagePlus aria-hidden />{t('starterPack.reopen')}</Button>}
      <FirstRunPackPrompt open={showFirstRunPrompt} language={language} onLanguageChange={setLanguage} onAccept={acceptPrompt} onDecline={declinePrompt} />
      <StarterPackDialog key={`${open}-${language}`} open={open} initialLanguage={language} automatic={automatic} onClose={() => { setAutomatic(false); setOpen(false); }} onComplete={state.dismiss} />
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
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/65 backdrop-blur-sm" />
        <Dialog.Content aria-describedby="starter-pack-first-run-description" className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col gap-5 overflow-y-auto rounded-2xl border border-line bg-surface p-6 shadow-pop outline-none">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent"><PackagePlus aria-hidden /></span>
            <div><Dialog.Title className="m-0 text-xl font-bold text-fg">{t('starterPack.firstRunTitle')}</Dialog.Title><Dialog.Description id="starter-pack-first-run-description" className="mt-1 mb-0 text-sm text-fg-muted">{t('starterPack.firstRunDescription')}</Dialog.Description></div>
          </div>
          <div className="flex flex-col gap-2 rounded-xl border border-line bg-bg/50 p-4">
            <p className="m-0 text-sm font-semibold text-fg">{t('starterPack.firstRunIncludesTitle')}</p>
            <p className="m-0 text-xs leading-relaxed text-fg-muted">{t('starterPack.firstRunIncludes')}</p>
          </div>
          <section className="flex flex-col gap-2" aria-labelledby="starter-pack-first-run-language">
            <h3 id="starter-pack-first-run-language" className="m-0 text-sm font-semibold text-fg">{t('starterPack.language')}</h3>
            <p className="m-0 text-xs text-fg-muted">{t('starterPack.firstRunLanguageHint')}</p>
            <div className="flex gap-2">
              {(['en', 'es'] as const).map((value) => <Button key={value} variant={language === value ? 'primary' : 'secondary'} aria-pressed={language === value} onClick={() => onLanguageChange(value)}>{value === 'en' ? 'English' : 'Español'}{language === value && <Check aria-hidden />}</Button>)}
            </div>
          </section>
          <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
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
  const [includeEvents, setIncludeEvents] = useState(true);
  const [includeGreeting, setIncludeGreeting] = useState(true);
  const [includeQueue, setIncludeQueue] = useState(true);
  const [includeStreamControls, setIncludeStreamControls] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const commands = useChannelQuery(channel.id, 'commands', channelPath(channel.id, 'commands'), commandListSchema);
  const events = useChannelQuery(channel.id, 'events', channelPath(channel.id, 'events'), eventListSchema);
  const lists = useChannelQuery(channel.id, 'lists', channelPath(channel.id, 'lists'), listListSchema);
  const saveCommand = useChannelWrite(channel.id, 'commands', commandSchema);
  const saveEvent = useChannelWrite(channel.id, 'events', eventSchema);
  const saveList = useChannelWrite(channel.id, 'lists');
  const labels = nameForLanguage(language);
  const localizedEvents = starterEvents(language);
  const streamPack = streamCommands(language);

  const hasCommand = (alias: string) => commands.data?.some((command) => command.aliases.some((existing) => existing.toLowerCase() === alias.toLowerCase())) ?? false;
  const hasEvent = (eventKey: string) => events.data?.some((event) => event.sourceType === 'eventsub' && event.eventKey === eventKey && event.action.length > 0) ?? false;
  const hasList = lists.data?.some((list) => list.name.toLowerCase() === labels.list.toLowerCase()) ?? false;
  const ready = commands.isSuccess && events.isSuccess && lists.isSuccess;
  const remaining = Number(includeEvents && localizedEvents.some(({ key }) => !hasEvent(key)))
    + Number(includeGreeting && !hasCommand(language === 'es' ? 'hola' : 'hello'))
    + Number(includeQueue && !hasList && listCommands(language, labels.list).some(({ aliases }) => !hasCommand(aliases[0])))
    + Number(includeStreamControls && streamPack.some(({ aliases }) => !hasCommand(aliases[0])));

  const apply = async () => {
    if (!ready) return;
    setSaving(true);
    setError('');
    let added = 0;
    try {
      if (includeEvents) {
        for (const event of localizedEvents) {
          if (hasEvent(event.key)) continue;
          await saveEvent.mutateAsync({ path: channelPath(channel.id, 'events', 'eventsub', event.key), method: 'PUT', body: { action: event.action } });
          added += 1;
        }
      }
      if (includeGreeting) {
        const command = greetingCommand(language);
        if (!hasCommand(command.aliases[0])) {
          await saveCommand.mutateAsync({ path: channelPath(channel.id, 'commands'), method: 'POST', body: command });
          added += 1;
        }
      }
      if (includeQueue) {
        const pair = listCommands(language, labels.list);
        if (!hasList) {
          for (const command of pair) {
            if (hasCommand(command.aliases[0])) continue;
            await saveCommand.mutateAsync({ path: channelPath(channel.id, 'commands'), method: 'POST', body: command });
            added += 1;
          }
          await saveList.mutateAsync({ path: channelPath(channel.id, 'lists', labels.list), method: 'PUT', body: {} });
          added += 1;
        }
      }
      if (includeStreamControls) {
        const [titleCommand, gameLookupCommand, gameCommand] = streamPack;
        if (!hasCommand(titleCommand.aliases[0])) {
          await saveCommand.mutateAsync({ path: channelPath(channel.id, 'commands'), method: 'POST', body: titleCommand });
          added += 1;
        }
        const hasLookup = hasCommand(gameLookupCommand.aliases[0]);
        const hasGame = hasCommand(gameCommand.aliases[0]);
        if (!hasLookup && !hasGame) {
          for (const command of [gameLookupCommand, gameCommand]) {
            await saveCommand.mutateAsync({ path: channelPath(channel.id, 'commands'), method: 'POST', body: command });
            added += 1;
          }
        }
      }
      showToast({ tone: 'success', title: added ? t('starterPack.done') : t('starterPack.noChanges') });
      trackPanelEvent('starter_pack_completed', {
        events: includeEvents,
        greeting: includeGreeting,
        queue: includeQueue,
        stream_controls: includeStreamControls,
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
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/65 backdrop-blur-sm" />
        <Dialog.Content aria-describedby="starter-pack-description" className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col gap-5 overflow-y-auto rounded-2xl border border-line bg-surface p-6 shadow-pop outline-none">
          <div className="flex items-start justify-between gap-4">
            <div><Dialog.Title className="m-0 text-xl font-bold text-fg">{automatic ? t('starterPack.firstRunReviewTitle') : t('starterPack.dialogTitle')}</Dialog.Title><Dialog.Description id="starter-pack-description" className="mt-1 mb-0 text-sm text-fg-muted">{automatic ? t('starterPack.firstRunReviewDescription') : t('starterPack.dialogDescription')}</Dialog.Description></div>
            <Dialog.Close asChild><Button variant="ghost" size="iconSm" aria-label={t('common.close')}><X aria-hidden /></Button></Dialog.Close>
          </div>

          <section className="flex flex-col gap-2" aria-labelledby="starter-pack-language">
            <h3 id="starter-pack-language" className="m-0 text-sm font-semibold text-fg">{t('starterPack.language')}</h3>
            <p className="m-0 text-xs text-fg-muted">{t('starterPack.languageHint')}</p>
            <div className="flex gap-2">
              {(['en', 'es'] as const).map((value) => <Button key={value} variant={language === value ? 'primary' : 'secondary'} aria-pressed={language === value} onClick={() => setLanguage(value)}>{value === 'en' ? 'English' : 'Español'}{language === value && <Check aria-hidden />}</Button>)}
            </div>
          </section>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex gap-3 rounded-xl border border-line bg-bg/50 p-4">
              <input id="starter-pack-events" aria-label={t('starterPack.events.title')} type="checkbox" checked={includeEvents} onChange={(event) => { setIncludeEvents(event.target.checked); trackPanelEvent('starter_pack_group_toggled', { group: 'events', selected: event.target.checked }); }} className="mt-1 accent-violet-400" />
              <span><strong className="block text-sm text-fg">{t('starterPack.events.title')}</strong><span className="mt-1 block text-xs text-fg-muted">{t('starterPack.events.summary')}</span><span className="mt-3 block text-xs leading-5 text-fg-soft">{localizedEvents.map(({ label }) => label).join(' · ')}</span></span>
            </div>
            <div className="flex gap-3 rounded-xl border border-line bg-bg/50 p-4">
              <input id="starter-pack-greeting" aria-label={t('starterPack.greeting')} type="checkbox" checked={includeGreeting} onChange={(event) => { setIncludeGreeting(event.target.checked); trackPanelEvent('starter_pack_group_toggled', { group: 'greeting', selected: event.target.checked }); }} className="mt-1 accent-violet-400" />
              <span><strong className="block text-sm text-fg">{t('starterPack.greeting')}</strong><span className="mt-1 block text-xs text-fg-muted">{language === 'es' ? '!hola' : '!hello'} · {language === 'es' ? '¡Hola, {USER.displayName}!' : 'Hi, {USER.displayName}!'}</span></span>
            </div>
            <div className="flex gap-3 rounded-xl border border-line bg-bg/50 p-4 sm:col-span-2">
              <input id="starter-pack-queue" aria-label={t('starterPack.queueTitle')} type="checkbox" checked={includeQueue} onChange={(event) => { setIncludeQueue(event.target.checked); trackPanelEvent('starter_pack_group_toggled', { group: 'queue', selected: event.target.checked }); }} className="mt-1 accent-violet-400" />
              <span><strong className="block text-sm text-fg">{t('starterPack.queueTitle')}</strong><span className="mt-1 block text-xs text-fg-muted">{t('starterPack.queueSummary', { commands: labels.display, list: labels.list })}</span></span>
            </div>
            <div className="flex gap-3 rounded-xl border border-line bg-bg/50 p-4 sm:col-span-2">
              <input id="starter-pack-stream-controls" aria-label={t('starterPack.streamTitle')} type="checkbox" checked={includeStreamControls} onChange={(event) => { setIncludeStreamControls(event.target.checked); trackPanelEvent('starter_pack_group_toggled', { group: 'stream_controls', selected: event.target.checked }); }} className="mt-1 accent-violet-400" />
              <span><strong className="block text-sm text-fg">{t('starterPack.streamTitle')}</strong><span className="mt-1 block text-xs text-fg-muted">{language === 'es' ? '!titulo / !juego' : '!title / !game'} · {t('starterPack.streamDescription')}</span><span className="mt-2 block text-xs text-warn">{t('starterPack.streamPermission')}</span></span>
            </div>
          </div>

          <p className="m-0 rounded-lg bg-raised px-3 py-2 text-xs text-fg-muted">{t('starterPack.existingHint')}</p>
          <ErrorMessage error={commands.error ?? events.error ?? lists.error} />
          {error && <p role="alert" className="m-0 rounded-lg bg-error-soft px-3 py-2 text-sm text-error">{error}</p>}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
            <span className="text-xs text-fg-muted">{ready ? t('starterPack.readyCount', { count: remaining }) : t('common.loading')}</span>
            <div className="flex gap-2"><Button variant="secondary" onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" disabled={!ready || saving || remaining === 0} onClick={() => void apply()}>{saving ? t('starterPack.applying') : t('starterPack.apply')}</Button></div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
