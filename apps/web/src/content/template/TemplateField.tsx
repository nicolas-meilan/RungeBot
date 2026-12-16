import { lazy, Suspense, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from 'react';
import type { TemplateContext } from '../../docs/model';
import { entriesFor, FUNCTIONS, REQUEST_VARIABLES, type ReferenceEntry } from '../../docs/reference';
import { pick, useDocsLanguage } from '../../docs/shared';
import type { TemplateTarget } from '../../docs/templateTarget';
import { cn } from '../../ui/cn';
import { useVariablesWithLists } from './channelVariables';
import type { TemplateCompletion } from './TemplateEditor';

// CodeMirror is large: only the pages with a template load it.
const TemplateEditor = lazy(() => import('./TemplateEditor'));

const NO_ENTRIES: ReferenceEntry[] = [];
const NO_FUNCTIONS: string[] = [];

/**
 * The field of a text with variables and functions: a response, an action, a URL, a header. It looks like the
 * panel's inputs, and `contexts` (or `variables`) decide what it suggests, as in <TemplateHelp>.
 */
export const TemplateField = ({ id, label, value, onChange, contexts, eventVariables = NO_ENTRIES, variables, allowSecrets = false, json, singleLine = false, required = false, placeholder, className, ref, ...data }: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  contexts?: TemplateContext[];
  /** What the event of this action brings, before the general variables. */
  eventVariables?: ReferenceEntry[];
  /** Only these variables and no functions: an overlay field. */
  variables?: ReferenceEntry[];
  /** The field is a request header: secrets can go in it. */
  allowSecrets?: boolean;
  json?: boolean;
  singleLine?: boolean;
  required?: boolean;
  placeholder?: string;
  className?: string;
  ref?: Ref<TemplateTarget>;
  'data-first-create'?: string;
}) => {
  const language = useDocsLanguage();
  const editor = useRef<TemplateTarget>(null);
  // The channel's lists are read once the field is used, not for every field of the page.
  const [used, setUsed] = useState(false);
  const channelVariables = useVariablesWithLists(used && variables === undefined);
  const contextKey = contexts?.join(' ') ?? '';

  const completions = useMemo(() => {
    const here = contextKey.split(' ').filter(Boolean) as TemplateContext[];
    const completion = (kind: TemplateCompletion['kind'], own = false) => ({ name, insert, description }: ReferenceEntry): TemplateCompletion => ({
      name, insert, description: pick(description, language).replaceAll('`', ''), kind, own,
    });
    const writable = (entry: ReferenceEntry) => !entry.name.includes('<') && (allowSecrets || !entry.secret);
    if (variables) return variables.filter(writable).map(completion('variable'));
    return [
      ...eventVariables.map(completion('variable', true)),
      ...entriesFor([...channelVariables, ...REQUEST_VARIABLES], here).filter(writable).map(completion('variable')),
      ...entriesFor(FUNCTIONS, here).map(completion('function')),
    ];
  }, [contextKey, variables, eventVariables, channelVariables, allowSecrets, language]);

  useImperativeHandle(ref, () => ({
    // Until the editor loads, the text goes at the end.
    insert: (text) => { if (editor.current) editor.current.insert(text); else onChange(`${value}${text}`); },
    focus: () => editor.current?.focus(),
  }), [value, onChange]);

  // A label only focuses native fields by itself.
  useEffect(() => {
    const labels = [...document.querySelectorAll<HTMLLabelElement>('label')].filter((each) => each.htmlFor === id);
    const focus = () => editor.current?.focus();
    labels.forEach((each) => each.addEventListener('click', focus));
    return () => labels.forEach((each) => each.removeEventListener('click', focus));
  }, [id]);

  return (
    <div
      className={cn(
        'relative flex w-full min-w-0 overflow-hidden rounded-lg border border-line-strong bg-bg transition-[border-color,box-shadow] duration-150',
        'hover:border-fg-muted/50 focus-within:border-accent focus-within:ring-4 focus-within:ring-accent/20 hover:focus-within:border-accent',
        singleLine ? 'h-10' : 'min-h-28 resize-y',
        className,
      )}
      {...data}
    >
      {required && (
        // The browser's own "fill in this field": the editor is not a form field, so this one answers for it.
        <input
          className="pointer-events-none absolute bottom-0 left-4 h-px w-px border-0 p-0 opacity-0" tabIndex={-1} aria-hidden required
          value={value} onChange={() => undefined} onFocus={() => editor.current?.focus()}
        />
      )}
      <Suspense fallback={<span className="px-3.5 py-2.5 font-mono text-[13px] leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap text-fg-soft">{value}</span>}>
        <TemplateEditor
          ref={editor} id={id} label={label} value={value} onChange={onChange} completions={completions} json={json} singleLine={singleLine}
          functions={variables ? NO_FUNCTIONS : undefined} required={required} placeholder={placeholder} onFocus={() => setUsed(true)}
        />
      </Suspense>
    </div>
  );
};
