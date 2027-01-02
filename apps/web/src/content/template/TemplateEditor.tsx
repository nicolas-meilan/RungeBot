import { acceptCompletion, autocompletion, closeBrackets, closeBracketsKeymap, completionKeymap, type Completion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { Compartment, EditorState, Prec, StateField, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, keymap, placeholder as placeholderText, tooltips, type DecorationSet } from '@codemirror/view';
import { minimalSetup } from 'codemirror';
import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { caretOffset, type TemplateTarget } from '../../docs/templateTarget';
import i18n from '../../i18n';
import { scanJsonTemplate, scanTemplate, type TemplateSyntax } from './templateSyntax';

/** What typing { offers: how it is written, what it is, and whether it goes first. */
export interface TemplateCompletion {
  name: string;
  insert: string;
  description: string;
  kind: 'variable' | 'function';
  /** Of this very event: before the general ones. */
  own?: boolean;
}

/** The panel's look (theme.css), also for the completions, which open over the page. */
const theme = EditorView.theme({
  '&': { flex: '1 1 auto', minHeight: '0', minWidth: '0', color: 'var(--color-fg)', fontSize: '13px' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'ui-monospace, "Cascadia Code", Consolas, monospace', lineHeight: '1.65' },
  '.cm-content': { caretColor: 'var(--color-accent)', padding: '10px 0' },
  // The browser's own caret: the one CodeMirror draws blinks with an endless animation, which keeps the CPU and the GPU busy.
  '.cm-cursorLayer': { display: 'none' },
  '&.cm-editor .cm-content, &.cm-editor .cm-line': { caretColor: 'var(--color-accent) !important' },
  '.cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection': { backgroundColor: 'rgb(139 92 246 / 0.35) !important' },
  '.cm-line': { padding: '0 14px' },
  '.cm-placeholder': { color: 'var(--color-fg-muted)', opacity: '0.7' },
  '.tpl-variable': { color: '#7dd3fc' },
  '.tpl-function': { color: '#c4b5fd', fontWeight: '600' },
  '.tpl-command': { color: '#f9a8d4' },
  '.tpl-string': { color: '#86efac' },
  '.tpl-number': { color: '#fdba74' },
  '.tpl-operator': { color: '#fde68a' },
  '.tpl-property': { color: 'var(--color-fg-soft)' },
  '.tpl-punctuation': { color: 'var(--color-fg-muted)' },
  '.tpl-pair': { backgroundColor: 'rgb(169 139 255 / 0.3)', borderRadius: '2px', color: 'var(--color-fg)' },
  '.tpl-error, .tpl-error span': { color: 'var(--color-error)' },
  '.tpl-error': { textDecoration: 'underline wavy var(--color-error)', textUnderlineOffset: '3px', backgroundColor: 'var(--color-error-soft)' },
  '&.cm-tooltip, .cm-tooltip': { backgroundColor: 'var(--color-raised)', color: 'var(--color-fg)', border: '1px solid var(--color-line-strong)', borderRadius: '8px' },
  '.cm-tooltip.cm-completionInfo': { padding: '8px 10px', maxWidth: '280px', fontSize: '12px', lineHeight: '1.5', color: 'var(--color-fg-soft)' },
  '.cm-tooltip.cm-tooltip-autocomplete > ul': { fontSize: '12px', maxHeight: '18em', borderRadius: '7px' },
  '.cm-tooltip-autocomplete > ul > li': { padding: '4px 8px !important' },
  '.cm-tooltip-autocomplete > ul > li[aria-selected]': { backgroundColor: 'var(--color-active)', color: 'var(--color-fg)' },
  '.cm-completionMatchedText': { textDecoration: 'none', color: 'var(--color-accent)' },
}, { dark: true });

/** The syntax of the document, read again when it changes. */
const syntaxField = (json: boolean, functions?: string[]): StateField<TemplateSyntax> => {
  const scan = (state: EditorState) => (json ? scanJsonTemplate : scanTemplate)(state.doc.toString(), functions);
  return StateField.define({ create: scan, update: (syntax, transaction) => (transaction.docChanged ? scan(transaction.state) : syntax) });
};

const decorate = (state: EditorState, { tokens, pairs, errors }: TemplateSyntax): DecorationSet => {
  const { head, empty } = state.selection.main;
  const pair = empty ? pairs.find(([open, close]) => [open, open + 1, close, close + 1].includes(head)) : undefined;
  const marks: Range<Decoration>[] = [
    ...tokens.map(({ from, to, type }) => Decoration.mark({ class: `tpl-${type}` }).range(from, to)),
    ...errors.map(({ from, to, type }) => Decoration.mark({ class: 'tpl-error', attributes: { title: i18n.t(`templateEditor.${type}`) } }).range(from, to)),
    ...(pair ?? []).map((at) => Decoration.mark({ class: 'tpl-pair' }).range(at, at + 1)),
  ];
  return Decoration.set(marks, true);
};

/** A field of one line keeps it: what is pasted loses its line breaks. */
const onOneLine = (text: string): string => text.replace(/\s*[\r\n]+\s*/g, ' ');

const oneLine: Extension = [
  EditorView.clipboardInputFilter.of(onOneLine),
  EditorState.transactionFilter.of((transaction) => (transaction.docChanged && transaction.newDoc.lines > 1 ? [] : transaction)),
  // As in any input: Enter sends the form (the completions take it first while they are open).
  keymap.of([{ key: 'Enter', run: (view) => { view.dom.closest('form')?.requestSubmit(); return true; } }]),
  EditorView.theme({
    '.cm-content': { padding: '8px 0' },
    '.cm-scroller': { scrollbarWidth: 'none' },
  }),
];

export interface TemplateEditorProps {
  id: string;
  /** The text of its label, which cannot point to it as it does to an input. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  completions: TemplateCompletion[];
  /** The text is JSON, with templates in its values. */
  json?: boolean;
  singleLine?: boolean;
  /** The functions it knows, instead of all of them. */
  functions?: string[];
  required?: boolean;
  placeholder?: string;
  onFocus?: () => void;
  ref?: Ref<TemplateTarget>;
}

/** The code field of templates: colors, the pair of the brace at the cursor, what never closes, and completions. */
const TemplateEditor = ({ id, label, value, onChange, completions, json = false, singleLine = false, functions, required = false, placeholder, onFocus, ref }: TemplateEditorProps) => {
  const host = useRef<HTMLDivElement>(null);
  /** Whether the person has been in the field, and so chose where the cursor is. */
  const touched = useRef(false);
  const view = useRef<EditorView | null>(null);
  const attributes = useRef(new Compartment());
  const latest = useRef({ onChange, onFocus, completions });
  useEffect(() => { latest.current = { onChange, onFocus, completions }; }, [onChange, onFocus, completions]);

  const contentAttributes = () => EditorView.contentAttributes.of({
    id, 'aria-label': label, spellcheck: 'false', autocapitalize: 'off', ...(required ? { 'aria-required': 'true' } : {}),
  });

  useEffect(() => {
    const syntax = syntaxField(json, functions);

    const complete = (context: CompletionContext): CompletionResult | null => {
      const word = context.matchBefore(/\{[A-Za-z0-9_.-]*/);
      if (!word) return null;
      const options = latest.current.completions.map(({ name, insert, description, kind, own }, index): Completion => ({
        label: kind === 'function' ? `{${name}=(…)}` : insert,
        // The reference's order, the most used first, instead of the alphabet's.
        sortText: String(index).padStart(4, '0'),
        type: kind,
        info: description,
        boost: own ? 2 : kind === 'variable' ? 1 : 0,
        apply: (editor, _completion, from, to) => {
          // The brace that closed by itself goes with the one being completed.
          const closed = editor.state.field(syntax).pairs.some(([open, close]) => open === from && close === to);
          editor.dispatch({
            changes: { from, to: closed ? to + 1 : to, insert },
            selection: { anchor: from + caretOffset(insert) },
            userEvent: 'input.complete',
          });
        },
      }));
      return { from: word.from, options, validFor: /^\{[A-Za-z0-9_.-]*$/ };
    };

    const created = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: singleLine ? onOneLine(value) : value,
        extensions: [
          theme,
          syntax,
          EditorView.decorations.compute(['doc', 'selection', syntax], (state) => decorate(state, state.field(syntax))),
          autocompletion({ override: [complete], activateOnTyping: true, icons: false }),
          tooltips({ parent: document.body }),
          closeBrackets(),
          // Parentheses close by themselves only inside an expression: in the text of a message, :( is just text.
          EditorState.languageData.of((state, position) => [{
            closeBrackets: {
              brackets: state.field(syntax).expressions.some(({ from, to }) => from < position && position < to) ? ['{', '('] : ['{'],
              before: ')]}:;>/,"\'',
            },
          }]),
          Prec.high(keymap.of([{ key: 'Tab', run: acceptCompletion }])),
          keymap.of([...closeBracketsKeymap, ...completionKeymap]),
          singleLine ? oneLine : EditorView.lineWrapping,
          // So the line being written is never left behind the bar that saves (ui/SaveBar), at the bottom of the page.
          EditorView.scrollMargins.of(() => ({ bottom: 96 })),
          // Undo and the usual keys, after the field's own.
          minimalSetup,
          placeholder ? placeholderText(placeholder) : [],
          attributes.current.of(contentAttributes()),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) latest.current.onChange(update.state.doc.toString());
            if (update.selectionSet) touched.current = true;
            if (update.focusChanged && update.view.hasFocus) {
              touched.current = true;
              latest.current.onFocus?.();
            }
          }),
        ],
      }),
    });
    view.current = created;
    return () => { created.destroy(); view.current = null; };
    // The view is created once: value and label follow in the effects below, and the rest never changes for a field.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useImperativeHandle(ref, () => ({
    insert: (text) => {
      const current = view.current;
      if (!current) return;
      let { from, to } = current.state.selection.main;
      let written = text;
      // Nobody put the cursor anywhere yet: it goes after what is there, apart from it.
      if (!touched.current) {
        from = to = current.state.doc.length;
        if (from && !/\s$/.test(current.state.doc.toString())) written = ` ${text}`;
        touched.current = true;
      }
      current.dispatch({ changes: { from, to, insert: written }, selection: { anchor: from + written.length - text.length + caretOffset(text) }, scrollIntoView: true });
    },
    focus: () => view.current?.focus(),
  }), []);

  useEffect(() => {
    view.current?.dispatch({ effects: attributes.current.reconfigure(contentAttributes()) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, label, required]);

  // Another value from outside (a preset, a removed header): replace the document.
  useEffect(() => {
    const current = view.current;
    // The editor's line breaks are always \n: another kind is not another text.
    const next = singleLine ? onOneLine(value) : value.replace(/\r\n?/g, '\n');
    if (current && current.state.doc.toString() !== next) {
      current.dispatch({ changes: { from: 0, to: current.state.doc.length, insert: next } });
    }
  }, [value, singleLine]);

  return <div ref={host} className="flex min-h-0 min-w-0 flex-1" />;
};

export default TemplateEditor;
