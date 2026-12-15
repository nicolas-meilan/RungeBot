import * as Dialog from '@radix-ui/react-dialog';
import { BookOpen, Braces, ExternalLink, Search, X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useContext, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiRequest } from '../api/apiClient';
import { channelResourceKey } from '../api/keys';
import { CurrentChannelContext } from '../channel/currentChannel';
import { listListSchema } from '../content/lists/lists';
import { channelPath } from '../content/resources';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { cn } from '../ui/cn';
import { Input } from '../ui/form';
import type { TemplateContext } from './model';
import { channelListEntries, entriesFor, FUNCTIONS, REQUEST_VARIABLES, VARIABLES, type ReferenceEntry } from './reference';
import { CopyButton, InlineText, inlineCodeClass, pick, useContextLabels, useDocsLanguage } from './shared';
import { DocsLink } from './DocsLink';

/** Where the cursor goes after inserting: inside the first (), before a closing .}, or at the end. */
const caretOffset = (text: string): number => {
  const parentheses = text.indexOf('()');
  if (parentheses >= 0) return parentheses + 1;
  if (text.endsWith('.}')) return text.length - 1;
  return text.length;
};

/** A field the help can insert into: the text goes where the cursor was, which stays after it. */
export interface TemplateTarget {
  insert: (text: string) => void;
  /** Puts the focus back on the field, with the cursor after the last insertion. */
  focus: () => void;
}

/**
 * Connects an input or textarea to the help: pass `attach` (a callback ref) as the field's `ref` and the target
 * to <TemplateHelp>. Neither reads the field during render.
 */
export const useTemplateField = <Element extends HTMLInputElement | HTMLTextAreaElement>(value: string, onChange: (value: string) => void) => {
  const field = useRef<Element | null>(null);
  // While the help is open the field has no focus: the next insertion goes after the previous one.
  const caret = useRef<number | undefined>(undefined);
  const attach = useCallback((element: Element | null) => { field.current = element; }, []);
  const target: TemplateTarget = {
    insert: (text) => {
      const element = field.current;
      const start = caret.current ?? element?.selectionStart ?? value.length;
      const end = caret.current ?? element?.selectionEnd ?? value.length;
      onChange(`${value.slice(0, start)}${text}${value.slice(end)}`);
      caret.current = start + caretOffset(text);
    },
    focus: () => {
      const element = field.current;
      const position = caret.current;
      caret.current = undefined;
      if (!element) return;
      element.focus();
      if (position !== undefined) element.setSelectionRange(position, position);
    },
  };
  return { attach, target };
};

/**
 * The variables with the channel's own lists after the generic LIST, read while the help is open (the same
 * query as the Lists page, so a change to a list shows here too).
 */
const useVariablesWithLists = (enabled: boolean): ReferenceEntry[] => {
  const channel = useContext(CurrentChannelContext);
  const path = channel ? channelPath(channel.id, 'lists') : '';
  const lists = useQuery({
    queryKey: channel ? [...channelResourceKey(channel.id, 'lists'), path] : ['no-channel-lists'],
    queryFn: () => apiRequest(path, listListSchema),
    enabled: enabled && channel !== undefined,
  });
  return useMemo(() => {
    const own = channelListEntries(lists.data ?? []);
    return VARIABLES.flatMap((entry) => (entry.name === 'LIST' ? [entry, ...own] : [entry]));
  }, [lists.data]);
};

const Entry = ({ entry, target, allowSecrets, onInserted }: {
  entry: ReferenceEntry; target?: TemplateTarget; allowSecrets: boolean; onInserted: () => void;
}) => {
  const { t } = useTranslation();
  const language = useDocsLanguage();
  const contextLabels = useContextLabels();
  const example = entry.example ? pick(entry.example, language) : undefined;
  const canInsert = target && (!entry.secret || allowSecrets);
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-line bg-bg/50 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <code className={cn(inlineCodeClass, 'text-[13px] font-semibold')}>{entry.name.includes('<') ? `{${entry.name}}` : entry.insert.startsWith('{') ? entry.insert : entry.name}</code>
        {entry.secret && <Badge tone="warn" title={t('templateHelp.secretHint')}>{t('docs.secret')}</Badge>}
        <span className="ml-auto flex flex-wrap gap-1">{contextLabels(entry.contexts).map((label) => <Badge key={label}>{label}</Badge>)}</span>
      </div>
      <p className="m-0 text-[13px] leading-relaxed text-fg-soft"><InlineText text={pick(entry.description, language)} /></p>
      {example && <code className={cn(inlineCodeClass, 'block w-full px-2 py-1.5 text-[12px] whitespace-pre-wrap')}>{example}</code>}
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
export const TemplateHelp = ({ contexts = [], variables, target, allowSecrets = false, label, className, linkStyle = false, firstCreatePanelTarget, onOpenChange }: {
  contexts?: TemplateContext[];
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
    const all = variables ?? (tab === 'variables' ? entriesFor([...channelVariables, ...REQUEST_VARIABLES], contexts) : entriesFor(FUNCTIONS, contexts));
    const words = query.trim().toLowerCase();
    if (!words) return all;
    return all.filter((entry) => `${entry.name} ${pick(entry.description, language)}`.toLowerCase().includes(words));
  }, [tab, contexts, variables, channelVariables, query, language]);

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
          <ul className="m-0 flex min-h-0 flex-1 list-none flex-col gap-2 overflow-y-auto p-4">
            {entries.map((entry) => (
              <Entry key={entry.name} entry={entry} target={target} allowSecrets={allowSecrets} onInserted={() => { inserted.current = true; }} />
            ))}
            {entries.length === 0 && <li className="text-sm text-fg-muted">{t('templateHelp.empty')}</li>}
          </ul>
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
