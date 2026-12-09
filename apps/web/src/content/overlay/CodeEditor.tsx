import { autocompletion, type Completion, type CompletionContext, type CompletionResult, type CompletionSource } from '@codemirror/autocomplete';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { basicSetup } from 'codemirror';
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';

export type CodeLanguage = 'html' | 'css' | 'js';

/** A variable the code can use: its name (DATA.user_name) and what it is. */
export interface CodeVariable {
  name: string;
  description: string;
}

/** The panel's dark look (Midnight tokens) for the editor and its completions. */
const theme = EditorView.theme({
  '&': { backgroundColor: '#11141c', color: '#e6e8ef', fontSize: '13px', borderRadius: '8px', border: '1px solid var(--color-line-strong, #2c3142)' },
  '&.cm-focused': { outline: '2px solid rgb(139 92 246 / 0.45)', outlineOffset: '1px' },
  '.cm-scroller': { fontFamily: 'ui-monospace, "Cascadia Code", Consolas, monospace', lineHeight: '1.6' },
  '.cm-content': { caretColor: '#c4b5fd', padding: '10px 0' },
  '.cm-gutters': { backgroundColor: '#11141c', color: '#5b6275', border: 'none' },
  '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: 'rgb(255 255 255 / 0.04)' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': { backgroundColor: 'rgb(139 92 246 / 0.35) !important' },
  '.cm-tooltip': { backgroundColor: '#1a1e29', border: '1px solid #2c3142', borderRadius: '8px', overflow: 'hidden' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'rgb(139 92 246 / 0.35)', color: '#fff' },
  '.cm-completionDetail': { color: '#8b92a5', fontStyle: 'normal', marginLeft: '8px' },
}, { dark: true });

const highlight = HighlightStyle.define([
  { tag: [tags.tagName, tags.keyword, tags.modifier], color: '#c4b5fd' },
  { tag: [tags.attributeName, tags.propertyName], color: '#7dd3fc' },
  { tag: [tags.string, tags.attributeValue], color: '#86efac' },
  { tag: [tags.number, tags.bool, tags.null, tags.unit], color: '#fdba74' },
  { tag: [tags.comment], color: '#6b7280', fontStyle: 'italic' },
  { tag: [tags.function(tags.variableName), tags.className], color: '#f9a8d4' },
  { tag: [tags.operator, tags.punctuation, tags.angleBracket], color: '#9ca3af' },
]);

/** In HTML, `{` offers the trigger's variables, written out. */
const variableCompletions = (variables: CodeVariable[]): CompletionSource => (context: CompletionContext): CompletionResult | null => {
  const word = context.matchBefore(/\{[A-Z][A-Za-z0-9_.-]*|\{/);
  if (!word) return null;
  const options: Completion[] = variables.map(({ name, description }) => ({
    label: `{${name}}`, apply: `{${name}}`, detail: description, type: 'variable',
  }));
  return { from: word.from, options, validFor: /^\{[A-Za-z0-9_.-]*\}?$/ };
};

/** In JavaScript, `RUNGE_EVENT.` offers the same variables, as the object holds them. */
const eventCompletions = (variables: CodeVariable[]): CompletionSource => (context: CompletionContext): CompletionResult | null => {
  const word = context.matchBefore(/(?:window\.)?RUNGE_EVENT\.[A-Za-z0-9_.]*/);
  if (!word) return null;
  const start = word.text.indexOf('RUNGE_EVENT.') + 'RUNGE_EVENT.'.length;
  const options: Completion[] = variables.map(({ name, description }) => {
    // Indexes go in brackets in JavaScript: data.0.id → data[0].id.
    const path = name.split('.').map((part, index) => (index > 0 && /^\d+$/.test(part) ? `[${part}]` : `${index > 0 ? '.' : ''}${part}`)).join('');
    return { label: path, detail: description, type: 'property' };
  });
  return { from: word.from + start, options, validFor: /^[A-Za-z0-9_.[\]]*$/ };
};

const languageOf = (language: CodeLanguage, variables: CodeVariable[]): Extension => {
  switch (language) {
  case 'html': return [html(), html().language.data.of({ autocomplete: variableCompletions(variables) })];
  case 'css': return css();
  case 'js': return [javascript(), javascript().language.data.of({ autocomplete: eventCompletions(variables) })];
  }
};

/** A code field: highlighting, closing tags and brackets, search, and completions (tags, properties, the trigger's variables). */
const CodeEditor = ({ id, value, language, variables, labelledBy, onChange, ref }: {
  /** Insert (at the cursor) and focus, for the Variables button. */
  ref?: Ref<{ insert: (text: string) => void; focus: () => void }>;
  id: string;
  value: string;
  language: CodeLanguage;
  variables: CodeVariable[];
  labelledBy?: string;
  onChange: (value: string) => void;
}) => {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const languageSlot = useRef(new Compartment());
  const changed = useRef(onChange);
  useEffect(() => { changed.current = onChange; }, [onChange]);

  useEffect(() => {
    const created = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup,
          theme,
          syntaxHighlighting(highlight),
          autocompletion({ activateOnTyping: true }),
          EditorView.lineWrapping,
          languageSlot.current.of(languageOf(language, variables)),
          EditorView.contentAttributes.of({ id, ...(labelledBy ? { 'aria-labelledby': labelledBy } : {}), spellcheck: 'false', autocapitalize: 'off' }),
          EditorView.updateListener.of((update) => { if (update.docChanged) changed.current(update.state.doc.toString()); }),
        ],
      }),
    });
    view.current = created;
    return () => { created.destroy(); view.current = null; };
    // The view is created once; value, language, and variables follow in the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useImperativeHandle(ref, () => ({
    insert: (text) => {
      const current = view.current;
      if (!current) return;
      const { from, to } = current.state.selection.main;
      current.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length } });
    },
    focus: () => view.current?.focus(),
  }), []);

  useEffect(() => {
    view.current?.dispatch({ effects: languageSlot.current.reconfigure(languageOf(language, variables)) });
  }, [language, variables]);

  // Another value from outside (a tab switch, a reset): replace the document without echoing it.
  useEffect(() => {
    const current = view.current;
    if (current && current.state.doc.toString() !== value) {
      current.dispatch({ changes: { from: 0, to: current.state.doc.length, insert: value } });
    }
  }, [value]);

  return <div ref={host} className="min-h-56 [&_.cm-editor]:min-h-56" />;
};

export default CodeEditor;
