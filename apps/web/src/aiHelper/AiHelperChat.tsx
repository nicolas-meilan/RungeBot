import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ArrowUp, Brain, Clock, ListChecks, MessageCircle, MonitorPlay, Plus, SquareTerminal, Swords, X, Zap, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AI_HELPER_MAX_TEXT_LENGTH, aiHelperConversationSchema,
  type AiHelperConfirmation, type AiHelperConversation, type AiHelperMessage, type AiHelperResult,
} from '@runge-bot/contracts/aiHelper';
import { commandSchema } from '@runge-bot/contracts/channels';
import { z } from 'zod';
import { overlaySettingsSchema } from '@runge-bot/contracts/overlay';
import { apiRequest } from '../api/apiClient';
import { channelKey } from '../api/keys';
import { channelPath } from '../content/resources';
import i18n, { currentLanguage } from '../i18n';
import { Button } from '../ui/Button';
import { cn } from '../ui/cn';
import { Alert, ErrorMessage, Loading } from '../ui/messages';
import { TargetLink, type LinkTarget } from '../ui/TargetLink';
import { helperGradientClass } from './look';
import type { Box } from './placement';
import { Markdown } from './Markdown';
import { matchPresets, presetsFor } from './presetMatches';
import { asksForAlert, matchEvents, readyMadeFor } from './readyMade';

type Item = Pick<AiHelperResult, 'kind' | 'name' | 'source'>;

const KIND_ICONS: Record<AiHelperResult['kind'], LucideIcon> = {
  command: SquareTerminal, reaction: MessageCircle, event: Zap, timer: Clock, list: ListChecks, alert: MonitorPlay,
};

const SUGGESTIONS = ['socials', 'subscriptions', 'raidAlert', 'giveaway'] as const;

/** A command by its `!name`; the rest by their name. An alert has the name of what shows it. */
const itemName = ({ kind, name, source }: Item): string => (
  kind === 'command' || (kind === 'alert' && source === 'command') ? `!${name}` : name
);

const itemTarget = (channelId: string, { kind, name, source }: Item): LinkTarget => {
  switch (kind) {
  case 'command': return { to: '/channels/$channelId/commands/$alias', params: { channelId, alias: name } };
  case 'reaction': return { to: '/channels/$channelId/reactions', params: { channelId }, search: { search: name } };
  case 'event': return { to: '/channels/$channelId/events/$sourceType/$eventKey', params: { channelId, sourceType: source ?? 'eventsub', eventKey: name } };
  case 'timer': return { to: '/channels/$channelId/timers/$name', params: { channelId, name } };
  case 'list': return { to: '/channels/$channelId/lists/$name', params: { channelId, name } };
  case 'alert': return { to: '/channels/$channelId/overlay', params: { channelId }, search: { trigger: `${source ?? 'command'}:${name}` } };
  }
};

const Bubble = ({ mine = false, children }: { mine?: boolean; children: ReactNode }) => (
  <div className={cn(
    'max-w-[90%] rounded-2xl px-3 py-2 text-sm [overflow-wrap:anywhere]',
    mine ? 'self-end rounded-br-sm bg-[#7650f0] whitespace-pre-wrap text-white' : 'self-start rounded-bl-sm bg-raised text-fg',
  )}>
    {children}
  </div>
);

/** What was saved or removed, with the way to it. */
const ResultCard = ({ channelId, result, onOpen }: { channelId: string; result: AiHelperResult; onOpen: () => void }) => {
  const { t } = useTranslation();
  const Icon = KIND_ICONS[result.kind];
  return (
    <div className="flex items-center gap-3 rounded-xl border border-line-strong bg-bg px-3 py-2.5">
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent" aria-hidden><Icon className="size-4.5" /></span>
      <div className="min-w-0 flex-1">
        <b className="block truncate font-mono text-[13px] text-fg" title={itemName(result)}>{itemName(result)}</b>
        <span className={cn('block text-xs', result.action === 'removed' ? 'text-fg-muted' : 'text-ok')}>{t(`aiHelper.result.${result.kind}.${result.action}`)}</span>
      </div>
      {result.action !== 'removed' && (
        <TargetLink
          target={itemTarget(channelId, result)}
          onClick={onOpen}
          className="inline-flex shrink-0 items-center gap-1 rounded text-[13px] font-semibold no-underline"
        >
          {t(`aiHelper.view.${result.kind}`)}<ArrowRight className="size-3.5" aria-hidden />
        </TargetLink>
      )}
    </div>
  );
};

/** A change that waits for the person, or what they answered. */
const ConfirmationCard = ({ confirmation, disabled, onAnswer }: {
  confirmation: AiHelperConfirmation;
  disabled: boolean;
  onAnswer: (accept: boolean) => void;
}) => {
  const { t, i18n } = useTranslation();
  const id = useId();
  const { change, kind, status, detail, readyMade, also = [] } = confirmation;
  return (
    <div
      role="group"
      aria-labelledby={id}
      className={cn(
        'rounded-xl border p-3',
        change === 'create' ? 'border-warn/35 bg-warn-soft' : 'border-error/35 bg-error-soft',
        status !== 'pending' && 'border-line-strong bg-bg',
      )}
    >
      <b id={id} className="block text-sm [overflow-wrap:anywhere] text-fg">
        {t(`aiHelper.confirm.${change}`, { item: t(`aiHelper.kind.${kind}`), name: itemName(confirmation) })}
      </b>
      {status === 'pending' ? <>
        {(readyMade || change === 'create') && (
          <p className="mt-1 mb-0 text-xs text-fg-soft">{t(readyMade ? 'aiHelper.confirm.readyMadeHint' : 'aiHelper.confirm.requestHint')}</p>
        )}
        {also.length > 0 && (
          <p className="mt-1 mb-0 text-xs [overflow-wrap:anywhere] text-fg-soft">
            {t('aiHelper.confirm.also', {
              items: new Intl.ListFormat(i18n.language).format(also.map((item) => `${t(`aiHelper.kind.${item.kind}`)} ${itemName(item)}`)),
            })}
          </p>
        )}
        {change === 'remove' && kind === 'command' && <p className="mt-1 mb-0 text-xs text-fg-soft">{t('aiHelper.confirm.removeCommandHint')}</p>}
        {detail && (
          <pre className="mt-2 mb-0 max-h-32 overflow-y-auto rounded-lg border border-line bg-bg p-2 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere] text-fg-soft">
            {detail}
          </pre>
        )}
        <div className="mt-2.5 flex flex-wrap gap-2">
          <Button size="sm" variant={change === 'create' ? 'primary' : 'dangerSolid'} disabled={disabled} onClick={() => onAnswer(true)}>
            {t(`aiHelper.confirm.${change}Action`)}
          </Button>
          <Button size="sm" disabled={disabled} onClick={() => onAnswer(false)}>{t('aiHelper.confirm.cancel')}</Button>
        </div>
      </> : <span className="mt-0.5 block text-xs text-fg-muted">{t(`aiHelper.confirm.${status}`)}</span>}
    </div>
  );
};

/**
 * The chat of the AI helper. The server keeps the conversation and answers it whole after every
 * write; what it changed reaches the open pages through channel.changed.
 */
export const AiHelperChat = ({ channelId, open, box, onClose }: {
  channelId: string;
  open: boolean;
  /** Where it goes; without it, it fills the screen. */
  box?: Box;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  const id = useId();
  const queryClient = useQueryClient();
  const path = (...parts: string[]) => channelPath(channelId, 'ai-helper', ...parts);
  const queryKey = [...channelKey(channelId), 'ai-helper'];
  const [text, setText] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);

  const keepAnswer = {
    // A read on its way would bring the conversation from before this write.
    onMutate: () => queryClient.cancelQueries({ queryKey }),
    onSuccess: (conversation: AiHelperConversation) => { queryClient.setQueryData(queryKey, conversation); },
    onError: () => queryClient.invalidateQueries({ queryKey }),
  };
  const send = useMutation({
    ...keepAnswer,
    mutationFn: async (message: string) => {
      const matches = matchPresets(message);
      const stored = matches.length ? await apiRequest(channelPath(channelId, 'commands'), z.array(commandSchema)) : [];
      const presets = presetsFor(message, matches, stored, currentLanguage(), (language) => {
        const translate = i18n.getFixedT(language);
        return (key, values) => translate(key, { ...values });
      });
      const events = matchEvents(message);
      const canvas = events.length && asksForAlert(message) ? await apiRequest(channelPath(channelId, 'overlay', 'settings'), overlaySettingsSchema) : undefined;
      const readyMade = readyMadeFor(message, events, canvas, currentLanguage());
      return apiRequest(path('messages'), aiHelperConversationSchema, {
        method: 'POST', body: { text: message, ...(presets.length ? { presets } : {}), ...(readyMade.length ? { readyMade } : {}) },
      });
    },
  });
  const confirm = useMutation({
    ...keepAnswer,
    mutationFn: ({ confirmationId, accept }: { confirmationId: string; accept: boolean }) => (
      apiRequest(path('confirmations', confirmationId), aiHelperConversationSchema, { method: 'POST', body: { accept } })
    ),
  });
  const clear = useMutation({ ...keepAnswer, mutationFn: () => apiRequest(path(), aiHelperConversationSchema, { method: 'DELETE' }) });
  const busy = send.isPending || confirm.isPending || clear.isPending;
  const failure = send.error ?? confirm.error ?? clear.error;

  // The server forgets the conversation after a while: opening the chat reads it again.
  const conversation = useQuery({
    queryKey,
    queryFn: () => apiRequest(path(), aiHelperConversationSchema),
    enabled: open && !busy,
    staleTime: 0,
  });
  const messages = conversation.data?.messages ?? [];

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  useEffect(() => {
    if (open && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [open, messages.length, busy, failure]);

  const forgetFailures = () => {
    send.reset();
    confirm.reset();
    clear.reset();
  };
  const ask = (message: string) => {
    if (!message.trim() || busy) return;
    forgetFailures();
    setText('');
    // A message that did not arrive goes back to the box, unless another one is being written.
    send.mutate(message.trim(), { onError: () => setText((current) => current || message) });
    input.current?.focus();
  };
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    ask(text);
  };
  const onInputKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    ask(text);
  };
  const startOver = () => {
    forgetFailures();
    clear.mutate();
    input.current?.focus();
  };
  /** On a narrow window the chat covers the page it links to. */
  const onOpenResult = () => {
    if (window.matchMedia('(max-width: 639px)').matches) onClose();
  };

  const renderMessage = (message: AiHelperMessage) => (
    <div key={message.id} className="flex flex-col gap-2.5">
      {message.text && (
        message.role === 'user' ? <Bubble mine>{message.text}</Bubble> : <Bubble><Markdown text={message.text} /></Bubble>
      )}
      {message.results.map((result, index) => <ResultCard key={index} channelId={channelId} result={result} onOpen={onOpenResult} />)}
      {message.page && (
        <div className="flex items-center gap-3 rounded-xl border border-line-strong bg-bg px-3 py-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent" aria-hidden><Swords className="size-4.5" /></span>
          <b className="min-w-0 flex-1 text-[13px] text-fg">{t(`sections.${message.page}`)}</b>
          <TargetLink target={{ to: '/channels/$channelId/giveaways', params: { channelId } }} onClick={onOpenResult} className="inline-flex shrink-0 items-center gap-1 rounded text-[13px] font-semibold no-underline">
            {t('aiHelper.openPage')}<ArrowRight className="size-3.5" aria-hidden />
          </TargetLink>
        </div>
      )}
      {message.confirmations.map((confirmation) => (
        <ConfirmationCard
          key={confirmation.id}
          confirmation={confirmation}
          disabled={busy}
          onAnswer={(accept) => {
            forgetFailures();
            confirm.mutate({ confirmationId: confirmation.id, accept });
          }}
        />
      ))}
      {message.error && <Alert>{t(`aiHelper.error.${message.error}`)}</Alert>}
    </div>
  );

  return (
    // Escape from any control of the chat closes it.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <div
      role="dialog"
      aria-labelledby={`${id}-title`}
      hidden={!open}
      style={box}
      onKeyDown={(event) => { if (event.key === 'Escape' && !event.nativeEvent.isComposing) onClose(); }}
      className={cn(
        'fixed z-20 flex flex-col overflow-hidden bg-surface shadow-pop [&[hidden]]:hidden',
        box ? 'rounded-[18px] border border-line-strong' : 'inset-0',
      )}
    >
      <header className="flex items-center gap-2.5 border-b border-line bg-[linear-gradient(100deg,#8f6bff2e,#f08adb1c)] px-3.5 py-3">
        <span className={cn('grid size-8.5 shrink-0 place-items-center rounded-[10px] text-white', helperGradientClass)} aria-hidden>
          <Brain className="size-5" />
        </span>
        <div className="min-w-0 flex-1 leading-tight">
          <h2 id={`${id}-title`} className="m-0 text-sm font-semibold text-fg">{t('aiHelper.title')}</h2>
          <span className="text-xs text-fg-muted">{t('aiHelper.subtitle')}</span>
        </div>
        <Button
          variant="ghost" size="iconSm" aria-label={t('aiHelper.clear')} title={t('aiHelper.clear')}
          disabled={busy || !messages.length} onClick={startOver}
        >
          <Plus aria-hidden />
        </Button>
        <Button variant="ghost" size="iconSm" aria-label={t('aiHelper.close')} title={t('aiHelper.close')} onClick={onClose}><X aria-hidden /></Button>
      </header>
      <div
        ref={log}
        role="log"
        aria-label={t('aiHelper.conversation')}
        className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto overscroll-contain p-3.5"
      >
        {!messages.length && !send.isPending && (conversation.isPending ? <Loading /> : <>
          <Bubble>{t('aiHelper.greeting')}</Bubble>
          {SUGGESTIONS.map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              disabled={busy}
              onClick={() => ask(t(`aiHelper.suggestions.${suggestion}`))}
              className="cursor-pointer rounded-[10px] border border-line-strong px-3 py-2 text-left text-sm text-fg-soft transition-colors hover:border-accent/60 hover:bg-raised hover:text-fg"
            >
              {t(`aiHelper.suggestions.${suggestion}`)}
            </button>
          ))}
        </>)}
        {messages.map(renderMessage)}
        {send.isPending && <>
          <Bubble mine>{send.variables}</Bubble>
          <Loading label={t('aiHelper.thinking')} />
        </>}
        <ErrorMessage error={failure ?? conversation.error} />
      </div>
      <form onSubmit={onSubmit} className="px-3 pt-1">
        <div className="flex items-end gap-2 rounded-xl border border-line-strong bg-bg py-1.5 pr-1.5 pl-3 transition-colors focus-within:border-accent focus-within:ring-4 focus-within:ring-accent/20">
          <textarea
            ref={input}
            rows={1}
            value={text}
            maxLength={AI_HELPER_MAX_TEXT_LENGTH}
            aria-label={t('aiHelper.placeholder')}
            placeholder={t('aiHelper.placeholder')}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={onInputKeyDown}
            className="field-sizing-content max-h-32 min-w-0 flex-1 resize-none border-0 bg-transparent py-1.5 text-sm text-fg outline-none placeholder:text-fg-muted/70 focus-visible:outline-none"
          />
          <button
            type="submit"
            aria-label={t('aiHelper.send')}
            title={t('aiHelper.send')}
            disabled={busy || !text.trim()}
            className={cn(
              'grid size-8 shrink-0 cursor-pointer place-items-center rounded-[9px] text-white transition-opacity disabled:cursor-default disabled:opacity-40',
              'outline-none focus-visible:ring-4 focus-visible:ring-accent/50', helperGradientClass,
            )}
          >
            <ArrowUp className="size-4.5" aria-hidden />
          </button>
        </div>
      </form>
      <p className="m-0 px-3 pt-1.5 pb-2.5 text-center text-[11px] text-fg-muted">{t('aiHelper.disclaimer')}</p>
    </div>
  );
};
