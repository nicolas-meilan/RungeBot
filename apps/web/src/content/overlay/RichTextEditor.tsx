import { InputRule, mergeAttributes, Node, type Editor, type JSONContent } from '@tiptap/core';
import { BackgroundColor, Color, TextStyle as TextStyleMark } from '@tiptap/extension-text-style';
import { NodeSelection } from '@tiptap/pm/state';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  AlignCenter, AlignLeft, AlignRight, Baseline, Bold, Highlighter, Italic, Redo2, Strikethrough, Trash2, Underline, Undo2,
} from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  blockCss, isCompleteVariable, MAX_TEXT_SIZE, MIN_TEXT_SIZE, OPEN_VARIABLES, TEXT_ALIGNS, TEXT_FONTS, TEXT_PRESETS,
  type CssDeclarations, type RichTextLine, type RichTextMarks, type TextAlign, type TextFont, type TextPreset, type TextStyle,
} from '@runge-bot/contracts/overlayText';
import type { ReferenceEntry } from '../../docs/reference';
import { TemplateHelp } from '../../docs/TemplateHelp';
import type { TemplateTarget } from '../../docs/templateTarget';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { Field, Input } from '../../ui/form';
import { Select } from '../../ui/Select';

const TEXT_COLORS = ['#ffffff', '#000000', '#ffe14d', '#ff9f43', '#ff4d4d', '#ff5fa2', '#a78bfa', '#4da3ff', '#4dff88'];
const BACKGROUND_COLORS = ['#000000b3', '#ffffffe6', '#ffe14d', '#ff4d4d', '#ff5fa2', '#a78bfa', '#4da3ff', '#4dff88', '#111111'];

/** `rgb(1, 2, 3)` or `#abc` (pasted text) as #rrggbb[aa]; undefined when it is not a color. */
const toHex = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const color = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/.test(color)) return color;
  if (/^#[0-9a-f]{3}$/.test(color)) return `#${[...color.slice(1)].map((digit) => digit + digit).join('')}`;
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(color);
  if (!rgb) return undefined;
  const hex = (part: number) => Math.max(0, Math.min(255, Math.round(part))).toString(16).padStart(2, '0');
  const alpha = rgb[4] === undefined ? '' : hex(Number(rgb[4]) * 255);
  return `#${hex(Number(rgb[1]))}${hex(Number(rgb[2]))}${hex(Number(rgb[3]))}${alpha === 'ff' ? '' : alpha}`;
};

const marksToJson = (piece: RichTextMarks): JSONContent['marks'] => {
  const marks: NonNullable<JSONContent['marks']> = [];
  for (const flag of ['bold', 'italic', 'underline', 'strike'] as const) if (piece[flag]) marks.push({ type: flag });
  if (piece.color || piece.background) {
    marks.push({ type: 'textStyle', attrs: { color: piece.color ?? null, backgroundColor: piece.background ?? null } });
  }
  return marks.length ? marks : undefined;
};

const marksFromJson = (marks: JSONContent['marks']): RichTextMarks => {
  const piece: RichTextMarks = {};
  for (const mark of marks ?? []) {
    if (mark.type === 'bold' || mark.type === 'italic' || mark.type === 'underline' || mark.type === 'strike') piece[mark.type] = true;
    if (mark.type === 'textStyle') {
      const color = toHex(mark.attrs?.color);
      const background = toHex(mark.attrs?.backgroundColor);
      if (color) piece.color = color;
      if (background) piece.background = background;
    }
  }
  return piece;
};

/** The stored lines as the editor's document: one paragraph per line. */
export const linesToDoc = (lines: RichTextLine[]): JSONContent => ({
  type: 'doc',
  content: (lines.length ? lines : [[]]).map((line) => ({
    type: 'paragraph',
    ...(line.length ? {
      content: line.map((piece) => ({
        ...('variable' in piece ? { type: 'variable', attrs: { name: piece.variable } } : { type: 'text', text: piece.text }),
        marks: marksToJson(piece),
      })),
    } : {}),
  })),
});

/** The editor's document as stored lines: only the marks the overlay draws, colors as hex. */
export const docToLines = (doc: JSONContent): RichTextLine[] => {
  const lines = (doc.content ?? []).map((paragraph): RichTextLine => (paragraph.content ?? []).flatMap((node): RichTextLine => {
    const marks = marksFromJson(node.marks);
    if (node.type === 'variable' && typeof node.attrs?.name === 'string') return [{ variable: node.attrs.name, ...marks }];
    if (node.type === 'text' && node.text) return [{ text: node.text, ...marks }];
    return [];
  }));
  // A document with nothing written is no text at all.
  return lines.every((line) => line.length === 0) ? [] : lines;
};

/** The {VARIABLE} chip: one piece the overlay fills, which cannot be broken by typing inside it. */
/** What each editor's chip input rule accepts: the variables of its trigger. */
const acceptedBy = new WeakMap<Editor, (name: string) => boolean>();

const VariableNode = Node.create({
  name: 'variable',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() { return { name: { default: '' } }; },
  parseHTML() { return [{ tag: 'span[data-variable]', getAttrs: (element) => ({ name: (element as HTMLElement).getAttribute('data-variable') ?? '' }) }]; },
  renderHTML({ node, HTMLAttributes }) {
    const name = String(node.attrs.name);
    const complete = isCompleteVariable(name);
    return ['span', mergeAttributes(HTMLAttributes, {
      'data-variable': name,
      'data-incomplete': complete ? null : 'true',
      class: cn(
        'mx-0.5 inline-block rounded-md border px-1.5 align-baseline font-mono text-[0.72em] leading-[1.6] [text-shadow:none] [-webkit-text-stroke:0]',
        complete ? 'border-accent/50 bg-accent-soft text-accent' : 'border-error/70 bg-error-soft text-error',
      ),
    }), complete ? name : `${name}.?`];
  },
  renderText({ node }) { return `{${String(node.attrs.name)}}`; },
  addInputRules() {
    // Typing {DATA.user_name} turns it into a chip, when the trigger has that variable.
    return [new InputRule({
      find: /\{([A-Z][A-Z0-9_]*(?:\.[A-Za-z0-9_-]+)*)\}$/,
      handler: ({ state, range, match }) => {
        const name = match[1]!;
        if (!acceptedBy.get(this.editor)?.(name)) return null;
        state.tr.replaceWith(range.from, range.to, this.type.create({ name }));
      },
    })];
  },
});

const ToolButton = ({ label, active, onClick, children, disabled }: { label: string; active?: boolean; onClick: () => void; children: ReactNode; disabled?: boolean }) => (
  <button
    type="button" aria-label={label} title={label} aria-pressed={active} disabled={disabled}
    onMouseDown={(event) => event.preventDefault()} onClick={onClick}
    className={cn('grid size-8 place-items-center rounded-md text-fg-muted transition-colors hover:bg-active hover:text-fg disabled:opacity-40', active && 'bg-active text-fg')}
  >
    {children}
  </button>
);

/** A row of swatches with a custom color and "none". */
const Swatches = ({ label, colors, value, onPick, onClear }: { label: string; colors: string[]; value?: string; onPick: (color: string) => void; onClear: () => void }) => {
  const { t } = useTranslation();
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5 rounded-lg border border-line bg-bg p-2">
      {colors.map((color) => (
        <button
          key={color} type="button" aria-label={t('overlay.richText.useColor', { color })} title={color}
          onMouseDown={(event) => event.preventDefault()} onClick={() => onPick(color)}
          className={cn('size-6 rounded-full border border-white/30 shadow-inner', value === color && 'ring-2 ring-accent ring-offset-2 ring-offset-bg')}
          style={{ background: color }}
        />
      ))}
      <label className="relative grid size-6 cursor-pointer place-items-center overflow-hidden rounded-full border border-dashed border-white/40 text-[10px] text-fg-muted" title={t('overlay.richText.customColor')}>
        +
        <input type="color" aria-label={t('overlay.richText.customColor')} className="absolute inset-0 cursor-pointer opacity-0" value={(value ?? '#ffffff').slice(0, 7)} onChange={(event) => onPick(event.target.value)} />
      </label>
      <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onMouseDown={(event) => event.preventDefault()} onClick={onClear}>{t('overlay.richText.noColor')}</Button>
    </div>
  );
};

/** Under the text, when a chip is selected: the field of an open variable ({ENDPOINT_RESPONSE.<field>}). */
const VariablePath = ({ editor, name, position, suggestions }: { editor: Editor; name: string; position: number; suggestions: string[] }) => {
  const { t } = useTranslation();
  const id = useId();
  const [root, ...rest] = name.split('.');
  const open = (OPEN_VARIABLES as readonly string[]).includes(root!);
  const [path, setPath] = useState(rest.join('.'));
  const field = useRef<HTMLInputElement>(null);
  // A chip just inserted without its field: ask for it right away.
  useEffect(() => { if (open && !rest.length) field.current?.focus(); }, [open, rest.length]);
  const valid = !path || /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/.test(path);
  const apply = (next: string) => {
    editor.chain().command(({ tr }) => {
      tr.setNodeMarkup(position, undefined, { name: next ? `${root}.${next}` : root });
      // Keep the chip selected, so this field stays open while typing.
      tr.setSelection(NodeSelection.create(tr.doc, position));
      return true;
    }).run();
  };
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line bg-raised p-3" role="group" aria-label={t('overlay.richText.variable', { name })}>
      {open ? <>
        <Field label={t('overlay.richText.variablePath', { root })} htmlFor={`${id}-path`} hint={valid ? t('overlay.richText.variablePathHint') : t('overlay.richText.variablePathInvalid')}>
          <div className="flex items-center gap-1 font-mono text-sm">
            <span className="text-fg-muted">{root}.</span>
            <Input
              id={`${id}-path`} className="font-mono" value={path} ref={field} placeholder="data.0.id" aria-invalid={!valid}
              onChange={(event) => { setPath(event.target.value); if (/^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)*$/.test(event.target.value)) apply(event.target.value); }}
            />
          </div>
        </Field>
        {suggestions.length > 0 && <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-fg-muted">{t('overlay.richText.suggestions')}</span>
          {suggestions.map((suggestion) => (
            <Button key={suggestion} size="sm" variant="ghost" className="h-7 font-mono text-xs" onClick={() => { setPath(suggestion); apply(suggestion); }}>{suggestion}</Button>
          ))}
        </div>}
      </> : <p className="m-0 text-sm text-fg-soft">{t('overlay.richText.variableFixed', { name })}</p>}
      <Button size="sm" variant="ghost" className="self-start" onClick={() => editor.chain().focus().deleteSelection().run()}>
        <Trash2 aria-hidden />{t('overlay.richText.removeVariable')}
      </Button>
    </div>
  );
};

/** What the chip's path editor suggests for each open variable. */
const suggestionsFor = (root: string, variables: ReferenceEntry[], endpointFields: string[]): string[] => {
  if (root === 'ENDPOINT_RESPONSE') return endpointFields;
  return variables.map(({ name }) => name).filter((name) => name.startsWith(`${root}.`) && !name.includes('<')).map((name) => name.slice(root.length + 1));
};

const cssToReact = (css: CssDeclarations) => Object.fromEntries(Object.entries(css).map(([name, value]) => [
  name.startsWith('-') ? name.replace(/^-(\w)/, (_match, letter: string) => letter.toUpperCase()).replace(/-(\w)/g, (_match, letter: string) => letter.toUpperCase())
    : name.replace(/-(\w)/g, (_match, letter: string) => letter.toUpperCase()),
  value,
]));

/** The look of the whole text: a preset (as on short videos) and its font, size, alignment, and colors. */
const TextStyleControls = ({ id, style, onChange }: { id: string; style: TextStyle; onChange: (style: TextStyle) => void }) => {
  const { t } = useTranslation();
  const set = (changes: Partial<TextStyle>) => onChange({ ...style, ...changes });
  const alpha = parseInt(style.background.slice(7, 9) || 'ff', 16);
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-line bg-bg/50 p-3">
      <div role="radiogroup" aria-label={t('overlay.textStyle.preset')} className="grid max-w-lg grid-cols-2 gap-2 sm:grid-cols-4">
        {TEXT_PRESETS.map((preset: TextPreset) => (
          <button
            key={preset} type="button" role="radio" aria-checked={style.preset === preset} onClick={() => set({ preset })}
            className={cn('flex flex-col items-center gap-1.5 rounded-lg border p-2 text-xs text-fg-muted transition-colors hover:border-accent/60', style.preset === preset ? 'border-accent bg-accent-soft text-fg' : 'border-line bg-[#11141c]')}
          >
            <span className="grid h-10 w-full place-items-center overflow-hidden rounded-md bg-[repeating-conic-gradient(#2a2f3d_0%_25%,#1c202b_0%_50%)] bg-[length:12px_12px]">
              <span style={cssToReact(blockCss({ ...style, preset, size: 18 }))}>
                <span style={preset === 'tiktok' ? { backgroundColor: style.background, padding: '0.08em 0.45em', borderRadius: '0.28em' } : undefined}>Aa</span>
              </span>
            </span>
            {t(`overlay.textStyle.presets.${preset}`)}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-[14rem_6rem_auto] sm:justify-start">
        <Field label={t('overlay.textStyle.font')} htmlFor={`${id}-font`}>
          <Select id={`${id}-font`} value={style.font} onValueChange={(font) => set({ font: font as TextFont })}
            options={(Object.keys(TEXT_FONTS) as TextFont[]).map((font) => ({ value: font, label: t(`overlay.textStyle.fonts.${font}`) }))} />
        </Field>
        <Field label={t('overlay.textStyle.size')} htmlFor={`${id}-size`}>
          <Input id={`${id}-size`} type="number" min={MIN_TEXT_SIZE} max={MAX_TEXT_SIZE} value={style.size}
            onChange={(event) => set({ size: Math.max(MIN_TEXT_SIZE, Math.min(MAX_TEXT_SIZE, Math.round(Number(event.target.value) || MIN_TEXT_SIZE))) })} />
        </Field>
        <Field label={t('overlay.textStyle.align')}>
          <div role="radiogroup" aria-label={t('overlay.textStyle.align')} className="flex h-10 items-center gap-1 rounded-lg border border-line bg-bg px-1">
            {TEXT_ALIGNS.map((align: TextAlign) => {
              const Icon = align === 'left' ? AlignLeft : align === 'center' ? AlignCenter : AlignRight;
              return <ToolButton key={align} label={t(`overlay.textStyle.aligns.${align}`)} active={style.align === align} onClick={() => set({ align })}><Icon className="size-4" aria-hidden /></ToolButton>;
            })}
          </div>
        </Field>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        <label className="flex items-center gap-2 text-sm text-fg-soft">
          <input type="color" value={style.color.slice(0, 7)} onChange={(event) => set({ color: event.target.value })} className="size-8 cursor-pointer rounded border border-line bg-transparent" />
          {t('overlay.textStyle.color')}
        </label>
        {(style.preset === 'tiktok' || style.preset === 'box') && <>
          <label className="flex items-center gap-2 text-sm text-fg-soft">
            <input type="color" value={style.background.slice(0, 7)} onChange={(event) => set({ background: `${event.target.value}${style.background.slice(7, 9)}` })} className="size-8 cursor-pointer rounded border border-line bg-transparent" />
            {t('overlay.textStyle.background')}
          </label>
          <label className="flex w-48 flex-col gap-1 text-xs text-fg-muted">
            {t('overlay.textStyle.backgroundOpacity', { percent: Math.round(alpha / 2.55) })}
            <input type="range" min={0} max={255} value={alpha} className="accent-accent"
              onChange={(event) => set({ background: `${style.background.slice(0, 7)}${Number(event.target.value).toString(16).padStart(2, '0')}` })} />
          </label>
        </>}
        {style.preset === 'outline' && <label className="flex items-center gap-2 text-sm text-fg-soft">
          <input type="color" value={style.outline.slice(0, 7)} onChange={(event) => set({ outline: event.target.value })} className="size-8 cursor-pointer rounded border border-line bg-transparent" />
          {t('overlay.textStyle.outline')}
        </label>}
      </div>
    </div>
  );
};

/**
 * The text of a text element: a rich editor (bold, italic, underline, strike, color, background) with
 * variables as chips, and the look of the whole block.
 */
const RichTextEditor = ({ id, lines, style, variables, endpointFields, onChange, onStyleChange }: {
  id: string;
  lines: RichTextLine[];
  style: TextStyle;
  variables: ReferenceEntry[];
  endpointFields: string[];
  onChange: (lines: RichTextLine[]) => void;
  onStyleChange: (style: TextStyle) => void;
}) => {
  const { t } = useTranslation();
  const [palette, setPalette] = useState<'color' | 'background' | undefined>();
  const known = useMemo(() => new Set(variables.map(({ name }) => name)), [variables]);
  const changed = useRef(onChange);
  useEffect(() => { changed.current = onChange; }, [onChange]);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        blockquote: false, bulletList: false, code: false, codeBlock: false, heading: false, horizontalRule: false, listItem: false,
        listKeymap: false, orderedList: false, link: false, hardBreak: false, dropcursor: false, gapcursor: false, trailingNode: false,
      }),
      TextStyleMark, Color, BackgroundColor,
      VariableNode,
    ],
    content: linesToDoc(lines),
    editorProps: {
      attributes: {
        id, role: 'textbox', 'aria-multiline': 'true', 'aria-label': t('overlay.richText.editorLabel'),
        class: 'min-h-28 px-4 py-3 outline-none [&_p]:m-0',
      },
    },
    onUpdate: ({ editor: current }) => changed.current(docToLines(current.getJSON())),
  });

  // Typing {NAME} makes a chip only for this trigger's variables (or a field of an open one).
  useEffect(() => {
    if (!editor) return;
    acceptedBy.set(editor, (name) => known.has(name) || (OPEN_VARIABLES as readonly string[]).includes(name.split('.')[0]!));
  }, [editor, known]);

  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      if (!current) return undefined;
      const { selection } = current.state;
      // A selection over exactly one chip (a node selection, or the browser's text selection around it).
      const selected = selection instanceof NodeSelection ? selection.node
        : selection.to === selection.from + 1 ? current.state.doc.nodeAt(selection.from) : null;
      const chip = selected?.type.name === 'variable' ? { name: String(selected.attrs.name), position: selection.from } : undefined;
      return {
        bold: current.isActive('bold'), italic: current.isActive('italic'), underline: current.isActive('underline'), strike: current.isActive('strike'),
        color: toHex(current.getAttributes('textStyle').color), background: toHex(current.getAttributes('textStyle').backgroundColor),
        canUndo: current.can().undo(), canRedo: current.can().redo(), chip,
      };
    },
  });

  // Variables from the panel's Variables button go in as chips; an open one opens its field.
  const target: TemplateTarget = {
    insert: (text) => {
      if (!editor || editor.isDestroyed) return;
      const name = text.replace(/^\{|\}$/g, '').replace(/\.$/, '');
      editor.chain().focus().insertContent({ type: 'variable', attrs: { name } }).run();
      if (!isCompleteVariable(name)) {
        const position = editor.state.selection.from - 1;
        editor.chain().setNodeSelection(position).run();
      }
    },
    // The help may close after the editor went away (another element, another trigger).
    focus: () => { if (editor && !editor.isDestroyed) editor.commands.focus(); },
  };

  if (!editor || !state) return <div className="min-h-40 rounded-lg border border-line bg-[#11141c]" />;
  const block = blockCss({ ...style, size: Math.min(style.size, 30) });
  return (
    <div className="flex flex-col gap-2">
      <div role="toolbar" aria-label={t('overlay.richText.toolbar')} className="flex flex-wrap items-center gap-1 rounded-lg border border-line bg-bg p-1">
        <ToolButton label={t('overlay.richText.bold')} active={state.bold} onClick={() => editor.chain().focus().toggleBold().run()}><Bold className="size-4" aria-hidden /></ToolButton>
        <ToolButton label={t('overlay.richText.italic')} active={state.italic} onClick={() => editor.chain().focus().toggleItalic().run()}><Italic className="size-4" aria-hidden /></ToolButton>
        <ToolButton label={t('overlay.richText.underline')} active={state.underline} onClick={() => editor.chain().focus().toggleUnderline().run()}><Underline className="size-4" aria-hidden /></ToolButton>
        <ToolButton label={t('overlay.richText.strike')} active={state.strike} onClick={() => editor.chain().focus().toggleStrike().run()}><Strikethrough className="size-4" aria-hidden /></ToolButton>
        <span className="mx-1 h-5 w-px bg-line" aria-hidden />
        <ToolButton label={t('overlay.richText.textColor')} active={palette === 'color'} onClick={() => setPalette(palette === 'color' ? undefined : 'color')}>
          <Baseline className="size-4" aria-hidden style={{ color: state.color }} />
        </ToolButton>
        <ToolButton label={t('overlay.richText.background')} active={palette === 'background'} onClick={() => setPalette(palette === 'background' ? undefined : 'background')}>
          <Highlighter className="size-4" aria-hidden style={{ color: state.background?.slice(0, 7) }} />
        </ToolButton>
        <span className="mx-1 h-5 w-px bg-line" aria-hidden />
        <TemplateHelp variables={variables} target={target} className="h-8" />
        <span className="ml-auto flex gap-1">
          <ToolButton label={t('overlay.richText.undo')} disabled={!state.canUndo} onClick={() => editor.chain().focus().undo().run()}><Undo2 className="size-4" aria-hidden /></ToolButton>
          <ToolButton label={t('overlay.richText.redo')} disabled={!state.canRedo} onClick={() => editor.chain().focus().redo().run()}><Redo2 className="size-4" aria-hidden /></ToolButton>
        </span>
      </div>
      {palette === 'color' && <Swatches label={t('overlay.richText.textColor')} colors={TEXT_COLORS} value={state.color}
        onPick={(color) => editor.chain().focus().setColor(color).run()} onClear={() => editor.chain().focus().unsetColor().run()} />}
      {palette === 'background' && <Swatches label={t('overlay.richText.background')} colors={BACKGROUND_COLORS} value={state.background}
        onPick={(color) => editor.chain().focus().setBackgroundColor(color).run()} onClear={() => editor.chain().focus().unsetBackgroundColor().run()} />}
      <div className="overflow-hidden rounded-lg border border-line-strong bg-[repeating-conic-gradient(#232733_0%_25%,#1a1d27_0%_50%)] bg-[length:16px_16px] focus-within:border-accent focus-within:ring-4 focus-within:ring-accent/20"
        style={cssToReact(Object.fromEntries(Object.entries(block).filter(([name]) => !['background-color', 'padding', 'border-radius'].includes(name))))}>
        <EditorContent editor={editor} />
      </div>
      {state.chip && <VariablePath key={state.chip.position} editor={editor} name={state.chip.name} position={state.chip.position}
        suggestions={suggestionsFor(state.chip.name.split('.')[0]!, variables, endpointFields)} />}
      <TextStyleControls id={`${id}-style`} style={style} onChange={onStyleChange} />
    </div>
  );
};

export default RichTextEditor;
