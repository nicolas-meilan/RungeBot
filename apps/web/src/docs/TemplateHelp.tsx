import * as Dialog from '@radix-ui/react-dialog';
import { BookOpen, Braces, ExternalLink, Search, X } from 'lucide-react';
import { useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useVariablesWithLists } from '../content/template/channelVariables';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { cn } from '../ui/cn';
import { Input } from '../ui/form';
import type { TemplateContext } from './model';
import { entriesFor, FUNCTIONS, groupEntries, REQUEST_VARIABLES, type ReferenceEntry } from './reference';
import { CopyButton, EntryExample, InlineText, usageOf, inlineCodeClass, pick, useContextLabels, useDocsLanguage } from './shared';
import { DocsLink } from './DocsLink';
import type { TemplateTarget } from './templateTarget';

const NO_ENTRIES: ReferenceEntry[] = [];

/** Connects a <TemplateField> to the help: pass `field` as its `ref` and the target to <TemplateHelp>. */
export const useTemplateField = () => {
  const field = useRef<TemplateTarget>(null);
  const target = useMemo<TemplateTarget>(() => ({
    insert: (text) => field.current?.insert(text),
    focus: () => field.current?.focus(),
  }), []);
  return { field, target };
};

const Entry = ({ entry, target, allowSecrets, onInserted }: {
  entry: ReferenceEntry; target?: TemplateTarget; allowSecrets: boolean; onInserted: () => void;
}) => {
  const { t } = useTranslation();
  const language = useDocsLanguage();
  const contextLabels = useContextLabels();
  const canInsert = target && (!entry.secret || allowSecrets);
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-line bg-bg/50 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <code className={cn(inlineCodeClass, 'text-[13px] font-semibold')}>{entry.name.includes('<') ? `{${entry.name}}` : usageOf(entry, language)}</code>
        {entry.secret && <Badge tone="warn" title={t('templateHelp.secretHint')}>{t('docs.secret')}</Badge>}
        <span className="ml-auto flex flex-wrap gap-1">{contextLabels(entry.contexts).map((label) => <Badge key={label}>{label}</Badge>)}</span>
      </div>
      <p className="m-0 text-[13px] leading-relaxed text-fg-soft"><InlineText text={pick(entry.description, language)} /></p>
      <EntryExample entry={entry} className="block w-full px-2 py-1.5 text-[12px] whitespace-pre-wrap" />
      <div className="flex flex-wrap items-center gap-1.5">
        {canInsert && (
          <Button size="sm" onClick={() => { target.insert(entry.insert); onInserted(); }} aria-label={t('templateHelp.insertLabel', { name: entry.name })}>
            {t('templateHelp.insert')}
          </Button>
        )}
        <CopyButton text={entry.insert} what={entry.name} showLabel />
        <DocsLink
          className="ml-auto inline-flex items-center gap-1 text-xs text-fg-muted no-underline hover:text-fg"
          href={`/docs/${entry.page}#${entry.anchor}`}
        >
          {t('templateHelp.more')}<ExternalLink className="size-3" aria-hidden />
        </DocsLink>
      </div>
    </li>
  );
};

/**
 * The "Variables and functions" button of a template field: a side panel with what that field can
 * use (by its contexts), a search, and Insert (at the field's cursor) or Copy for each one. With
 * `variables` it lists only those (the overlay's), without functions.
 */
export const TemplateHelp = ({ contexts = [], eventVariables = NO_ENTRIES, variables, target, allowSecrets = false, label, className, linkStyle = false, firstCreatePanelTarget, onOpenChange }: {
  contexts?: TemplateContext[];
  /** What the event of this action brings, before the general variables. */
  eventVariables?: ReferenceEntry[];
  /** Only these variables, instead of what the contexts can use. */
  variables?: ReferenceEntry[];
  target?: TemplateTarget;
  /** The field is a request header: secrets can go in it. */
  allowSecrets?: boolean;
  /** The button's text: Variables and functions by default. */
  label?: string;
  className?: string;
  /** Show the dialog trigger as an inline documentation link. */
  linkStyle?: boolean;
  /** Spotlight the whole panel in the first-create guide. */
  firstCreatePanelTarget?: string;
  /** Notify an enclosing guide when this panel opens or closes. */
  onOpenChange?: (open: boolean) => void;
}) => {
  const { t } = useTranslation();
  const language = useDocsLanguage();
  const searchId = useId();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'variables' | 'functions'>('variables');
  const [query, setQuery] = useState('');
  const inserted = useRef(false);

  const onlyVariables = variables !== undefined;
  const channelVariables = useVariablesWithLists(open && !onlyVariables);
  const docsHref = onlyVariables ? `/docs/${variables[0]?.page ?? ''}` : '/docs';

  const entries = useMemo(() => {
    const all = variables ?? (tab === 'variables' ? [...eventVariables, ...entriesFor([...channelVariables, ...REQUEST_VARIABLES], contexts)] : entriesFor(FUNCTIONS, contexts));
    const words = query.trim().toLowerCase();
    if (!words) return all;
    return all.filter((entry) => `${entry.name} ${pick(entry.description, language)} ${entry.group ? t(`docs.reference.groups.${entry.group}`) : ''}`.toLowerCase().includes(words));
  }, [tab, contexts, eventVariables, variables, channelVariables, query, language, t]);

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { setOpen(next); onOpenChange?.(next); if (next) inserted.current = false; }}>
      <Dialog.Trigger asChild>
        {linkStyle ? (
          <button type="button" className={cn('inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-xs font-medium text-accent hover:underline', className)}>
            <Braces className="size-3.5" aria-hidden />
            {label ?? t(onlyVariables ? 'templateHelp.variables' : 'templateHelp.open')}
          </button>
        ) : (
          <Button size="sm" className={cn('h-7 border-accent/40 bg-accent-soft px-2.5 text-accent hover:border-accent/70 hover:bg-accent-soft hover:text-accent', className)}>
            <Braces aria-hidden />
            {label ?? t(onlyVariables ? 'templateHelp.variables' : 'templateHelp.open')}
          </Button>
        )}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/50 backdrop-blur-[2px]" />
        <Dialog.Content
          className="fixed inset-y-0 right-0 z-50 flex w-full max-w-md flex-col border-l border-line bg-surface shadow-pop outline-none"
          data-first-create={firstCreatePanelTarget}
          onCloseAutoFocus={(event) => {
            if (!inserted.current || !target) return;
            event.preventDefault();
            target.focus();
          }}
        >
          <div className="flex items-start justify-between gap-3 border-b border-line p-4">
            <div className="min-w-0">
              <Dialog.Title className="m-0 text-base font-semibold text-fg">{t(onlyVariables ? 'templateHelp.variables' : 'templateHelp.title')}</Dialog.Title>
              <Dialog.Description className="mt-1 mb-0 text-[13px] text-fg-muted">{t(onlyVariables ? 'templateHelp.variablesDescription' : 'templateHelp.description')}</Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label={t('templateHelp.close')}><X aria-hidden /></Button>
            </Dialog.Close>
          </div>
          <div className="flex flex-col gap-3 border-b border-line p-4">
            {!onlyVariables && <div className="flex gap-1 rounded-lg bg-bg p-1" role="group">
              {(['variables', 'functions'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={tab === option}
                  className={cn('h-8 flex-1 rounded-md text-sm font-medium text-fg-muted transition-colors hover:text-fg', tab === option && 'bg-active text-fg')}
                  onClick={() => setTab(option)}
                >
                  {t(`templateHelp.${option}`)}
                </button>
              ))}
            </div>}
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-fg-muted" aria-hidden />
              <Input id={searchId} type="search" className="pl-9" placeholder={t('templateHelp.search')} aria-label={t('templateHelp.search')} value={query} onChange={(event) => setQuery(event.target.value)} />
            </div>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-4">
            {groupEntries(entries).map(({ group, entries: grouped }) => (
              <section key={group ?? ''} className="flex flex-col gap-2">
                {group && <h3 className="m-0 text-xs font-semibold text-fg-muted">{t(`docs.reference.groups.${group}`)}</h3>}
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                  {grouped.map((entry) => (
                    <Entry key={entry.name} entry={entry} target={target} allowSecrets={allowSecrets} onInserted={() => { inserted.current = true; }} />
                  ))}
                </ul>
              </section>
            ))}
            {entries.length === 0 && <p className="m-0 text-sm text-fg-muted">{t('templateHelp.empty')}</p>}
          </div>
          <div className="border-t border-line p-4">
            <a className="inline-flex items-center gap-2 text-sm text-accent no-underline hover:underline" href={docsHref} target="_blank" rel="noreferrer">
              <BookOpen className="size-4" aria-hidden />{t(onlyVariables ? 'templateHelp.openPageDocs' : 'templateHelp.openDocs')}<ExternalLink className="size-3" aria-hidden />
            </a>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
