import { Link } from '@tanstack/react-router';
import { Bot, Brain, Check, Clock, Hourglass, KeyRound, Lightbulb, Link2, ListChecks, MessageCircle, MessageSquare, MonitorPlay, SlidersHorizontal, SquareTerminal, TriangleAlert, X, Zap, type LucideIcon, Send } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge, MethodBadge } from '../ui/Badge';
import { cn } from '../ui/cn';
import { DOC_USERS, type Block, type DocsPageId, type ExampleBlock, DiscordStep, type OverlayElementStep, type RecipeGroup, type Reply, type SetupStep, type Turn } from './model';
import { RECIPES } from './recipes';
import { ADMIN_BUILTINS, EVENTS, FUNCTIONS, groupEntries, INFO_BUILTINS, OVERLAY_VARIABLES, REQUEST_VARIABLES, VARIABLES, type BuiltinReference, type ReferenceEntry } from './reference';
import { CodeValue, EntryExample, InlineText, inlineCodeClass, pick, usageOf, useContextLabels, useDocsLanguage } from './shared';
import { useDocsSite } from './site/site';

const STEP_ICONS: Record<SetupStep['kind'], LucideIcon> = {
  command: SquareTerminal, reaction: MessageCircle, event: Zap, timer: Clock, list: ListChecks, variable: KeyRound, defaults: SlidersHorizontal, overlay: MonitorPlay, ai: Brain,
};

/** One field of a step: its label and what goes in it. */
const StepField = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid gap-1.5 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-3">
    <dt className="pt-1.5 text-[13px] font-medium text-fg-muted">{label}</dt>
    <dd className="m-0 min-w-0">{children}</dd>
  </div>
);

const Plain = ({ children }: { children: ReactNode }) => <span className="inline-block pt-1.5 text-sm text-fg">{children}</span>;

const json = (value: unknown) => JSON.stringify(value, null, 2);

/** One element of an overlay step: its type and settings as tags, and its text or URL to copy. */
const OverlayElementView = ({ element, number }: { element: OverlayElementStep; number: number }) => {
  const { t } = useTranslation();
  const tags = [
    element.file,
    element.delay ? t('docs.steps.element.delayed', { delay: element.delay, duration: element.duration }) : t('docs.steps.element.time', { duration: element.duration }),
    element.volume === undefined ? undefined : t('docs.steps.element.volume', { volume: element.volume }),
    element.style ? t(`overlay.textStyle.presets.${element.style}`) : undefined,
    element.size ? t('docs.steps.element.size', { size: element.size }) : undefined,
    element.visible === false ? t('docs.steps.element.hidden') : undefined,
    element.tts ? t('docs.steps.element.tts', { volume: element.ttsVolume ?? 100 }) : undefined,
  ].filter((tag): tag is string => !!tag);
  const what = t(`docs.steps.element.${element.type}`);
  return (
    <li className="flex flex-col gap-1.5 rounded-lg border border-line bg-bg/40 p-2.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="text-[13px] font-semibold text-fg">{number}. {what}</span>
        {tags.map((tag) => <Badge key={tag}>{tag}</Badge>)}
      </div>
      {element.text !== undefined && <CodeValue code={element.text} what={what} />}
      {element.url !== undefined && <CodeValue code={element.url} what={what} />}
    </li>
  );
};

/** The Discord part of a command or an event, as its editor shows it. */
const DiscordStepFields = ({ discord }: { discord: DiscordStep }) => {
  const { t } = useTranslation();
  return (
    <>
      <StepField label={t('discord.also')}><Plain>{t('docs.steps.fields.yes')}</Plain></StepField>
      {discord.message && <StepField label={t('discord.message')}><CodeValue code={discord.message} what={t('discord.message')} /></StepField>}
    </>
  );
};

/** What to create for one step, as the fields of the panel's editor. */
const StepCard = ({ step }: { step: SetupStep }) => {
  const { t } = useTranslation();
  const Icon = STEP_ICONS[step.kind];
  const f = (key: keyof ReturnType<typeof stepFieldKeys>) => t(stepFieldKeys()[key]);
  let title: string;
  let where: string;
  let fields: ReactNode;
  switch (step.kind) {
  case 'command': {
    const name = step.aliases.map((alias) => `!${alias}`).join(' ');
    title = t(step.subcommand ? 'docs.steps.subcommand' : 'docs.steps.command', { name: `!${step.aliases[0]}` });
    where = t('docs.steps.commandWhere');
    fields = (
        <>
          <StepField label={f('aliases')}><CodeValue code={name} what={f('aliases')} /></StepField>
          {step.roles && !step.roles.includes('BASIC') && <StepField label={f('role')}><Plain><code className={inlineCodeClass}>{step.roles.join(', ')}</code></Plain></StepField>}
          {step.subcommand && <StepField label={f('subcommand')}><Plain>{t('docs.steps.fields.yes')}</Plain></StepField>}
          {step.optional?.length ? <StepField label={f('optional')}><CodeValue code={step.optional.join(' ')} what={f('optional')} /></StepField> : null}
          {step.separator && <StepField label={f('separator')}><Plain>{step.separator === ' ' ? t('docs.steps.fields.space') : <code className={inlineCodeClass}>{step.separator}</code>}</Plain></StepField>}
          {step.request && (
            <>
              <StepField label={f('method')}><Plain><MethodBadge method={step.request.method} /></Plain></StepField>
              <StepField label={f('url')}><CodeValue code={step.request.url} what={f('url')} /></StepField>
              {Object.entries(step.request.headers ?? {}).length > 0 && (
                <StepField label={f('headers')}>
                  <div className="flex flex-col gap-1.5">
                    {Object.entries(step.request.headers ?? {}).map(([header, value]) => (
                      <div key={header} className="grid gap-1.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                        <CodeValue code={header} what={header} />
                        <CodeValue code={value} what={header} />
                      </div>
                    ))}
                  </div>
                </StepField>
              )}
              {step.request.body && <StepField label={f('body')}><CodeValue code={json(step.request.body)} what={f('body')} /></StepField>}
            </>
          )}
          <StepField label={f('response')}><CodeValue code={step.response} what={f('response')} /></StepField>
          {step.discord && <DiscordStepFields discord={step.discord} />}
          {step.request && <StepField label={f('error')}><CodeValue code={step.request.error ?? ''} what={f('error')} /></StepField>}
          {step.description && <StepField label={f('description')}><CodeValue code={step.description} what={f('description')} /></StepField>}
        </>
    );
    break;
  }
  case 'event':
    title = t(step.reward ? 'docs.steps.reward' : 'docs.steps.event', { name: step.key });
    where = t(step.reward ? 'docs.steps.rewardWhere' : 'docs.steps.eventWhere');
    fields = (
      <>
        <StepField label={f('action')}><CodeValue code={step.action} what={f('action')} /></StepField>
        {step.discord && <DiscordStepFields discord={step.discord} />}
        {step.cooldown !== undefined && <StepField label={f('wait')}><Plain>{step.cooldown}</Plain></StepField>}
      </>
    );
    break;
  case 'reaction':
    title = t('docs.steps.reaction', { name: step.phrases[0]! });
    where = t('docs.steps.reactionWhere');
    fields = (
        <>
          <StepField label={f('phrases')}><CodeValue code={step.phrases.join(' / ')} what={f('phrases')} /></StepField>
          <StepField label={f('reactionAction')}><CodeValue code={step.action} what={f('reactionAction')} /></StepField>
          {step.cooldown !== undefined && <StepField label={f('wait')}><Plain>{step.cooldown}</Plain></StepField>}
        </>
    );
    break;
  case 'timer':
    title = t('docs.steps.timer', { name: step.name });
    where = t('docs.steps.timerWhere');
    fields = (
        <>
          <StepField label={f('minutes')}><Plain>{step.minutes}</Plain></StepField>
          <StepField label={f('action')}><CodeValue code={step.action} what={f('action')} /></StepField>
        </>
    );
    break;
  case 'list':
    title = t('docs.steps.list', { name: step.name });
    where = t('docs.steps.listWhere');
    fields = (
        <>
          {step.items?.length ? (
            <StepField label={f('items')}>
              <div className="flex flex-col gap-1.5">
                {step.items.map((item) => <CodeValue key={String(item.key)} code={JSON.stringify(item)} what={String(item.key)} />)}
              </div>
            </StepField>
          ) : null}
          {step.expiration && (
            <>
              <StepField label={f('expiration')}><Plain>{step.expiration.minutes}</Plain></StepField>
              {step.expiration.action && <StepField label={f('expirationAction')}><CodeValue code={step.expiration.action} what={f('expirationAction')} /></StepField>}
            </>
          )}
        </>
    );
    break;
  case 'variable':
    title = t('docs.steps.variable', { name: step.name });
    where = t('docs.steps.variableWhere');
    fields = <StepField label={f('value')}><CodeValue code={step.value} what={f('value')} /></StepField>;
    break;
  case 'overlay': {
    const { trigger } = step;
    title = 'event' in trigger ? t('docs.steps.overlayEvent', { name: trigger.event })
      : 'reward' in trigger ? t('docs.steps.overlayReward', { name: trigger.reward })
        : t('docs.steps.overlayCommand', { name: trigger.command });
    where = t('docs.steps.overlayWhere');
    fields = (
        <>
          {step.cooldown ? <StepField label={f('cooldown')}><Plain>{step.cooldown}</Plain></StepField> : null}
          <StepField label={f('elements')}>
            <ol className="m-0 flex list-none flex-col gap-1.5 p-0">
              {step.elements.map((element, index) => <OverlayElementView key={index} element={element} number={index + 1} />)}
            </ol>
          </StepField>
        </>
    );
    break;
  }
  case 'defaults':
    title = t('docs.steps.defaults', { name: step.command });
    where = t('docs.steps.defaultsWhere');
    fields = (
        <>
          <StepField label={f('field')}><CodeValue code={step.field} what={f('field')} /></StepField>
          <StepField label={f('key')}><CodeValue code={step.key} what={f('key')} /></StepField>
          <StepField label={f('values')}><CodeValue code={JSON.stringify(step.values)} what={f('values')} /></StepField>
        </>
    );
    break;
  case 'ai':
    title = t('docs.steps.ai', { provider: step.provider });
    where = t('docs.steps.aiWhere');
    fields = (
        <>
          <StepField label={t('docs.steps.fields.url')}><CodeValue code={step.url} what={t('docs.steps.fields.url')} /></StepField>
          <StepField label={t('docs.steps.fields.model')}><CodeValue code={step.model} what={t('docs.steps.fields.model')} /></StepField>
          <StepField label={t('docs.steps.fields.trigger')}><CodeValue code={step.trigger} what={t('docs.steps.fields.trigger')} /></StepField>
          <StepField label={t('docs.steps.fields.language')}><Plain>{t(step.language === 'es' ? 'docs.steps.fields.spanish' : 'docs.steps.fields.english')}</Plain></StepField>
          <StepField label={t('docs.steps.fields.apiKey')}><Plain>{t('docs.steps.fields.provideOwnKey')}</Plain></StepField>
        </>
    );
    break;
  }
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent [&_svg]:size-4" aria-hidden><Icon /></span>
        <h4 className="m-0 font-mono text-sm font-semibold text-fg">{title}</h4>
        <span className="text-xs text-fg-muted">{where}</span>
      </div>
      {fields && <dl className="m-0 flex flex-col gap-2.5">{fields}</dl>}
    </li>
  );
};

const stepFieldKeys = () => ({
  aliases: 'docs.steps.fields.aliases',
  role: 'docs.steps.fields.role',
  response: 'docs.steps.fields.response',
  description: 'docs.steps.fields.description',
  subcommand: 'docs.steps.fields.subcommand',
  optional: 'docs.steps.fields.optional',
  separator: 'docs.steps.fields.separator',
  method: 'docs.steps.fields.method',
  url: 'docs.steps.fields.url',
  headers: 'docs.steps.fields.headers',
  body: 'docs.steps.fields.body',
  error: 'docs.steps.fields.error',
  action: 'docs.steps.fields.action',
  phrases: 'docs.steps.fields.phrases',
  reactionAction: 'docs.steps.fields.reactionAction',
  wait: 'docs.steps.fields.wait',
  minutes: 'docs.steps.fields.minutes',
  items: 'docs.steps.fields.items',
  expiration: 'docs.steps.fields.expiration',
  expirationAction: 'docs.steps.fields.expirationAction',
  value: 'docs.steps.fields.value',
  field: 'docs.steps.fields.field',
  key: 'docs.steps.fields.key',
  values: 'docs.steps.fields.values',
  cooldown: 'docs.steps.fields.cooldown',
  elements: 'docs.steps.fields.elements',
} as const);

export const StepsView = ({ steps }: { steps: SetupStep[] }) => (
  <ol className="m-0 flex list-none flex-col gap-3 p-0">
    {steps.map((step, index) => <StepCard key={index} step={step} />)}
  </ol>
);

const USER_COLORS: Record<keyof typeof DOC_USERS, string> = {
  viewer: 'text-sky-400',
  viewer2: 'text-emerald-400',
  subscriber: 'text-pink-400',
  vip: 'text-fuchsia-400',
  mod: 'text-lime-400',
  broadcaster: 'text-accent',
};

const BotReply = ({ reply }: { reply: Reply }) => {
  const { t } = useTranslation();
  const text = typeof reply === 'string' ? reply : reply.shown;
  return (
    <li className="flex gap-2 text-sm leading-relaxed">
      <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-accent">
        <Bot className="size-3.5" aria-hidden />botty
        <span className="sr-only"> ({t('docs.turns.bot')})</span>:
      </span>
      <span className="min-w-0 text-fg [overflow-wrap:anywhere]">
        {text}
        {typeof reply !== 'string' && <span className="ml-1.5 text-xs text-fg-muted italic">({t('docs.varies')})</span>}
      </span>
    </li>
  );
};

const SystemLine = ({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) => (
  <li className="flex items-center gap-2 py-0.5 text-xs text-fg-muted">
    <Icon className="size-3.5 shrink-0" aria-hidden />
    <span className="[overflow-wrap:anywhere]">{children}</span>
  </li>
);

const eventSummary = (turn: Extract<Turn, { kind: 'event' }>, anonymous: string): string => {
  const { data } = turn;
  const reward = data.reward && typeof data.reward === 'object' ? (data.reward as Record<string, unknown>).title : undefined;
  const key = typeof reward === 'string' ? `“${reward}”` : EVENTS.find(({ twitchType }) => twitchType === turn.type)?.key ?? turn.type;
  const who = [data.user_name, data.from_broadcaster_user_name].find((name) => typeof name === 'string' && name) as string | undefined;
  const extra = [data.bits !== undefined ? `${String(data.bits)} bits` : '', data.total !== undefined ? `× ${String(data.total)}` : '', data.viewers !== undefined ? `👥 ${String(data.viewers)}` : '']
    .filter(Boolean).join(' · ');
  const text = typeof data.user_input === 'string' && data.user_input ? data.user_input : typeof data.message === 'string' ? data.message : '';
  return [key, '—', who ?? anonymous, extra && `(${extra})`, text && `“${text}”`].filter(Boolean).join(' ');
};

/** A conversation in the chat: what people type, what happens on Twitch, and what the bot answers. */
export const ChatTranscript = ({ turns }: { turns: Turn[] }) => {
  const { t } = useTranslation();
  return (
    <ol className="m-0 flex list-none flex-col gap-1 rounded-xl border border-line bg-bg p-3.5 sm:p-4" aria-label={t('docs.inChat')}>
      {turns.map((turn, index) => {
        let head: ReactNode;
        switch (turn.kind) {
          case 'chat': {
            const user = DOC_USERS[turn.user];
            head = (
              <li className="flex gap-2 text-sm leading-relaxed">
                <span className={cn('shrink-0 font-semibold', USER_COLORS[turn.user])}>{user.displayName}:</span>
                <span className="min-w-0 font-mono text-[13px] text-fg-soft [overflow-wrap:anywhere]">{turn.message}</span>
              </li>
            );
            break;
          }
          case 'event':
            head = <SystemLine icon={Zap}>{t('docs.turns.event', { name: eventSummary(turn, t('docs.turns.anonymous')) })}</SystemLine>;
            break;
          case 'timer':
            head = <SystemLine icon={Clock}>{t('docs.turns.timer', { name: turn.name })}</SystemLine>;
            break;
          case 'expire':
            head = <SystemLine icon={Hourglass}>{t('docs.turns.expire', { name: turn.list })}</SystemLine>;
            break;
          case 'wait':
            head = <SystemLine icon={Clock}>{t('docs.turns.wait', { count: turn.seconds })}</SystemLine>;
            break;
        }
        return (
          <li key={index} className="flex flex-col gap-1 border-b border-line/60 pb-2 last:border-b-0 last:pb-0 [&+li]:pt-1">
            <ol className="m-0 flex list-none flex-col gap-1 p-0">
              {head}
              {turn.replies.map((reply, replyIndex) => <BotReply key={replyIndex} reply={reply} />)}
              {turn.kind === 'chat' && turn.replies.length === 0 && <SystemLine icon={MessageSquare}>{t('docs.noReply')}</SystemLine>}
              {'discord' in turn && turn.discord?.map((reply) => (
                <SystemLine key={typeof reply === 'string' ? reply : reply.shown} icon={Send}>{t('docs.turns.discord', { what: typeof reply === 'string' ? reply : reply.shown })}</SystemLine>
              ))}
              {(turn.kind === 'chat' || turn.kind === 'event') && turn.overlay && <SystemLine icon={MonitorPlay}>{t('docs.turns.overlay', { what: turn.overlay })}</SystemLine>}
            </ol>
          </li>
        );
      })}
    </ol>
  );
};

const ExampleView = ({ example }: { example: ExampleBlock }) => {
  const { t } = useTranslation();
  return (
    <figure className="m-0 flex flex-col gap-3 rounded-2xl border border-line bg-raised/30 p-4">
      <figcaption className="text-[11px] font-semibold tracking-wider text-fg-muted uppercase">{t('docs.example')}</figcaption>
      {example.steps?.length ? <StepsView steps={example.steps} /> : null}
      <ChatTranscript turns={example.conversation} />
    </figure>
  );
};

const TableView = ({ head, rows }: { head: ReactNode[]; rows: ReactNode[][] }) => (
  <div className="data-table-wrap overflow-x-auto">
    <table className="data-table">
      <thead><tr>{head.map((cell, index) => <th key={index}>{cell}</th>)}</tr></thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={index}>
            {row.map((cell, cellIndex) => <td key={cellIndex} data-label={typeof head[cellIndex] === 'string' ? head[cellIndex] as string : undefined}>{cell}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

/** A cell of a table; in the comparisons, "✓ " and "✗ " start what is better and what falls short. */
const TableCell = ({ text }: { text: string }) => {
  const verdict = /^([✓✗]) (.*)$/s.exec(text);
  if (!verdict) return <InlineText text={text} />;
  const better = verdict[1] === '✓';
  const Icon = better ? Check : X;
  return (
    <span className={cn('flex items-start gap-1.5', better ? 'font-semibold text-ok [&_a]:text-ok [&_a]:underline' : 'text-error')}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span><InlineText text={verdict[2]} /></span>
    </span>
  );
};

const ReferenceEntries = ({ entries, first }: { entries: ReferenceEntry[]; first: string }) => {
  const { t } = useTranslation();
  const language = useDocsLanguage();
  const contextLabels = useContextLabels();
  return groupEntries(entries).map(({ group, entries: grouped }) => (
    <Fragment key={group ?? ''}>
      {group && <p className="mt-6 mb-2 text-sm font-semibold text-fg">{t(`docs.reference.groups.${group}`)}</p>}
      <TableView
        head={[first, t('docs.reference.where'), t('docs.reference.what')]}
        rows={grouped.map((entry) => [
          <span key="name" className="flex flex-col items-start gap-1">
            <code className={inlineCodeClass}>{usageOf(entry, language)}</code>
            {entry.secret && <Badge tone="warn">{t('docs.secret')}</Badge>}
          </span>,
          <span key="where" className="flex flex-wrap gap-1">{contextLabels(entry.contexts).map((label) => <Badge key={label}>{label}</Badge>)}</span>,
          <span key="what" className="flex flex-col gap-1.5">
            <span><InlineText text={pick(entry.description, language)} /></span>
            <EntryExample entry={entry} className="w-fit" />
          </span>,
        ])}
      />
    </Fragment>
  ));
};

const OverlayVariableTable = () => {
  const { t } = useTranslation();
  const language = useDocsLanguage();
  return (
    <TableView
      head={[t('docs.reference.variable'), t('docs.reference.where'), t('docs.reference.what')]}
      rows={OVERLAY_VARIABLES.map((entry) => [
        <code key="name" className={inlineCodeClass}>{`{${entry.name}}`}</code>,
        <span key="where" className="flex flex-wrap gap-1">{entry.sources.map((source) => <Badge key={source}>{t(`docs.reference.overlaySources.${source}`)}</Badge>)}</span>,
        <span key="what" className="flex flex-col gap-1.5">
          <span><InlineText text={pick(entry.description, language)} /></span>
          {entry.example && <code className={cn(inlineCodeClass, 'w-fit')}>{pick(entry.example, language)}</code>}
        </span>,
      ])}
    />
  );
};

const BuiltinTable = ({ builtins }: { builtins: BuiltinReference[] }) => {
  const { t } = useTranslation();
  const language = useDocsLanguage();
  return (
    <TableView
      head={[t('docs.reference.command'), t('docs.reference.usage'), t('docs.reference.what')]}
      rows={builtins.map(({ command, usage, description }) => [
        <code key="c" className={inlineCodeClass}>{command}</code>,
        usage ? <code key="u" className={inlineCodeClass}>{usage}</code> : '',
        <InlineText key="d" text={description[language]} />,
      ])}
    />
  );
};

const ReferenceView = ({ of }: { of: Extract<Block, { type: 'reference' }>['of'] }) => {
  const { t } = useTranslation();
  const language = useDocsLanguage();
  switch (of) {
  case 'variables': return <ReferenceEntries entries={VARIABLES} first={t('docs.reference.variable')} />;
  case 'requestVariables': return <ReferenceEntries entries={REQUEST_VARIABLES} first={t('docs.reference.variable')} />;
  case 'functions': return <ReferenceEntries entries={FUNCTIONS} first={t('docs.reference.function')} />;
  case 'infoBuiltins': return <BuiltinTable builtins={INFO_BUILTINS} />;
  case 'adminBuiltins': return <BuiltinTable builtins={ADMIN_BUILTINS} />;
  case 'overlayVariables': return <OverlayVariableTable />;
  case 'events':
    return (
        <TableView
          head={[t('docs.reference.event'), t('docs.reference.when'), t('docs.reference.data')]}
          rows={EVENTS.map(({ key, twitchType, description, fields }) => [
            <span key="k" className="flex flex-col items-start gap-1"><code className={inlineCodeClass}>{key}</code><span className="text-xs text-fg-muted">{twitchType}</span></span>,
            <InlineText key="d" text={description[language]} />,
            <ul key="f" className="m-0 flex list-none flex-col gap-1.5 p-0">
              {fields.map(({ path, description: about }) => (
                <li key={path}><code className={inlineCodeClass}>{`{DATA.${path}}`}</code>{' '}<span className="text-xs text-fg-muted"><InlineText text={about[language]} /></span></li>
              ))}
            </ul>,
          ])}
        />
    );
  }
};

/** The recipes of a page as cards; on the recipes page, those of a group (or all of them). */
export const RecipeCards = ({ page, group }: { page?: DocsPageId; group?: RecipeGroup }) => {
  const { t } = useTranslation();
  const language = useDocsLanguage();
  const recipes = page && page !== 'recipes'
    ? RECIPES.filter(({ topics }) => topics.includes(page))
    : RECIPES.filter((recipe) => !group || recipe.group === group);
  if (recipes.length === 0) return null;
  return (
    <section aria-labelledby="recipes-of-page" className="flex flex-col gap-3">
      {page !== 'recipes' && <h2 id="recipes-of-page" className="m-0 mt-4 text-xl font-bold tracking-tight">{t('docs.relatedRecipes')}</h2>}
      <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
        {recipes.map(({ id, content }) => (
          <li key={id}>
            <Link
              to="/docs/recipes/$recipeId"
              params={{ recipeId: id }}
              className="flex h-full flex-col gap-1.5 rounded-xl border border-line bg-surface p-4 no-underline transition-colors hover:border-accent/50 hover:bg-raised"
            >
              <span className="text-[15px] font-semibold text-fg">{content[language].title}</span>
              <span className="text-sm text-fg-muted">{content[language].summary}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
};

/** A heading with an anchor: its id is the #fragment of links to it. Level 3 is a part of the section above. */
const SectionHeading = ({ id, text, level = 2 }: { id: string; text: string; level?: 2 | 3 }) => {
  const { t } = useTranslation();
  const Tag = level === 3 ? 'h3' : 'h2';
  return (
    <Tag
      id={id}
      className={cn(
        'group m-0 flex scroll-mt-24 items-center gap-2 font-bold tracking-tight text-fg',
        level === 3 ? 'mt-3 text-[17px]' : 'mt-8 border-t border-line pt-6 text-xl first:mt-0 first:border-0 first:pt-0',
      )}
    >
      <InlineText text={text} />
      <a href={`#${id}`} className="text-fg-muted opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100" aria-label={t('docs.sectionLink')}>
        <Link2 className="size-4" aria-hidden />
      </a>
    </Tag>
  );
};

export const BlockView = ({ block, page }: { block: Block; page: DocsPageId }) => {
  const site = useDocsSite();
  switch (block.type) {
  case 'heading': return <SectionHeading id={block.id} text={block.text} level={block.level} />;
  case 'paragraph': return <p className="m-0 text-[15px] leading-relaxed text-fg-soft"><InlineText text={block.text} /></p>;
  case 'image': return <figure className="m-0 flex flex-col gap-2"><img src={site ? `${site.basepaths.en === '/' ? '' : site.basepaths.en.replace(/\/+$/, '')}/docs/${block.src.replace(/^\/+/, '')}` : `/docs/${block.src.replace(/^\/+/, '')}`} alt={block.alt} width={block.width} height={block.height} loading="lazy" className="h-auto w-full rounded-xl border border-line" /><figcaption className="text-xs text-fg-muted">{block.caption}</figcaption></figure>;
  case 'list': {
    const ListTag = block.ordered ? 'ol' : 'ul';
    return (
        <ListTag className={cn('m-0 flex flex-col gap-1.5 pl-5 text-[15px] leading-relaxed text-fg-soft', block.ordered ? 'list-decimal' : 'list-disc')}>
          {block.items.map((item, index) => <li key={index}><InlineText text={item} /></li>)}
        </ListTag>
    );
  }
  case 'code':
    return (
        <figure className="m-0 flex flex-col gap-1.5">
          {block.caption && <figcaption className="text-xs text-fg-muted">{block.caption}</figcaption>}
          <CodeValue code={block.code} />
        </figure>
    );
  case 'table': return <TableView head={block.head} rows={block.rows.map((row) => row.map((cell, index) => <TableCell key={index} text={cell} />))} />;
  case 'note': {
    const Icon = block.tone === 'tip' ? Lightbulb : TriangleAlert;
    return (
        <aside className={cn('flex items-start gap-3 rounded-xl border px-4 py-3 text-sm leading-relaxed', block.tone === 'tip' ? 'border-accent/30 bg-accent-soft/40 text-fg-soft' : 'border-warn/30 bg-warn-soft text-fg-soft')}>
          <Icon className={cn('mt-0.5 size-4 shrink-0', block.tone === 'tip' ? 'text-accent' : 'text-warn')} aria-hidden />
          <span><InlineText text={block.text} /></span>
        </aside>
    );
  }
  case 'example': return <ExampleView example={block} />;
  case 'steps': return <StepsView steps={block.steps} />;
  case 'reference': return <ReferenceView of={block.of} />;
  case 'recipes': return <RecipeCards page={page} group={block.group} />;
  }
};

