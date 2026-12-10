/*
 * The rich text of overlay text elements: its stored shape, its styles, and how it is drawn. The
 * overlay page and the panel's canvas draw it with renderRichText, so both look the same. No Zod
 * here: the overlay page imports this file. The core validates the same shape
 * (libs/core/src/useCases/overlayText.ts; tests check both agree).
 */

/** The marks of a piece of text. Colors are #rrggbb or #rrggbbaa. */
export interface RichTextMarks {
  bold?: true;
  italic?: true;
  underline?: true;
  strike?: true;
  color?: string;
  background?: string;
}

/** A piece of a line: plain text, or a variable the overlay fills (`DATA.user_name`). */
export type RichTextInline = (RichTextMarks & { text: string }) | (RichTextMarks & { variable: string });

/** One line (paragraph) of the text. An empty one is an empty line. */
export type RichTextLine = RichTextInline[];

export const TEXT_PRESETS = ['classic', 'tiktok', 'outline', 'box'] as const;
export type TextPreset = typeof TEXT_PRESETS[number];

/** Fonts every Windows (and so OBS) has, by key. */
export const TEXT_FONTS = {
  sans: '"Segoe UI", Arial, Helvetica, sans-serif',
  rounded: '"Arial Rounded MT Bold", "Segoe UI", Arial, sans-serif',
  impact: 'Impact, "Arial Black", sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  mono: 'Consolas, "Courier New", monospace',
  comic: '"Comic Sans MS", "Segoe Print", cursive',
} as const;
export type TextFont = keyof typeof TEXT_FONTS;

export const TEXT_ALIGNS = ['left', 'center', 'right'] as const;
export type TextAlign = typeof TEXT_ALIGNS[number];

/** How the whole block looks. `background` is the line (tiktok) or box color; `outline` the letters' border. */
export interface TextStyle {
  preset: TextPreset;
  font: TextFont;
  size: number;
  align: TextAlign;
  color: string;
  background: string;
  outline: string;
}

export const MIN_TEXT_SIZE = 8;
export const MAX_TEXT_SIZE = 300;
export const MAX_TEXT_LINES = 100;
export const MAX_TEXT_PIECES = 1000;
/** Characters of the text as written (variables count by their name). */
export const MAX_RICH_TEXT_LENGTH = 2000;

export const DEFAULT_TEXT_STYLE: TextStyle = {
  preset: 'classic', font: 'sans', size: 48, align: 'center', color: '#ffffff', background: '#000000cc', outline: '#000000',
};

export const COLOR_PATTERN = /^#[0-9a-f]{6}([0-9a-f]{2})?$/;
/** A variable as written in templates, without braces: `DATA.user_name`, `ENDPOINT_RESPONSE.data.0.id`. */
export const VARIABLE_NAME_PATTERN = /^[A-Z][A-Z0-9_]*(?:\.[A-Za-z0-9_-]+)*$/;

/** Variables whose fields depend on the run (an API, a command's JSON): they need a path after the name. */
export const OPEN_VARIABLES = ['ENDPOINT_RESPONSE', 'DATA', 'EVENT'] as const;

/** Whether a variable name is complete: the open ones need at least one field. */
export const isCompleteVariable = (name: string): boolean => (
  VARIABLE_NAME_PATTERN.test(name) && !(OPEN_VARIABLES as readonly string[]).includes(name)
);

/** The text of a piece as written: variables in braces. */
export const pieceSource = (piece: RichTextInline): string => ('variable' in piece ? `{${piece.variable}}` : piece.text);

/** The lines as plain text, with each variable replaced by `resolve` (text-to-speech, length checks). */
export const richTextPlain = (lines: RichTextLine[], resolve: (name: string) => string = (name) => `{${name}}`): string => (
  lines.map((line) => line.map((piece) => ('variable' in piece ? resolve(piece.variable) : piece.text)).join('')).join('\n')
);

/** A text that was a plain string: one line per line break, without marks. */
export const richTextFromPlain = (text: string): RichTextLine[] => text.split('\n').map((line) => (line ? [{ text: line }] : []));

/** CSS declarations, kebab-case. */
export type CssDeclarations = Record<string, string>;

const CLONE_BOX: CssDeclarations = { 'box-decoration-break': 'clone', '-webkit-box-decoration-break': 'clone' };

/** The CSS of a piece of text with these marks. */
export const markCss = (marks: RichTextMarks): CssDeclarations => {
  const css: CssDeclarations = {};
  if (marks.bold) css['font-weight'] = '800';
  if (marks.italic) css['font-style'] = 'italic';
  const decorations = [marks.underline ? 'underline' : '', marks.strike ? 'line-through' : ''].filter(Boolean);
  if (decorations.length) css['text-decoration'] = decorations.join(' ');
  if (marks.color) css.color = marks.color;
  if (marks.background) Object.assign(css, CLONE_BOX, { 'background-color': marks.background, padding: '0 0.15em', 'border-radius': '0.15em' });
  return css;
};

/** The CSS of the whole block: font, size, alignment, and the preset's look. `scale` shrinks it for a smaller canvas. */
export const blockCss = (style: TextStyle, scale = 1): CssDeclarations => {
  const css: CssDeclarations = {
    'font-family': TEXT_FONTS[style.font],
    'font-size': `${style.size * scale}px`,
    'font-weight': '700',
    'line-height': style.preset === 'tiktok' ? '1.55' : '1.25',
    'text-align': style.align,
    color: style.color,
    'white-space': 'pre-wrap',
    'overflow-wrap': 'anywhere',
  };
  switch (style.preset) {
  case 'classic': return { ...css, 'text-shadow': '0 0.06em 0.18em rgba(0, 0, 0, 0.85)' };
  case 'outline': return { ...css, '-webkit-text-stroke': `${0.12 * style.size * scale}px ${style.outline}`, 'paint-order': 'stroke fill' };
  case 'box': return { ...css, 'background-color': style.background, padding: '0.35em 0.6em', 'border-radius': '0.3em' };
  case 'tiktok': return css;
  }
};

/** In the tiktok preset each line gets its own rounded background, as on short videos. */
export const lineCss = (style: TextStyle): CssDeclarations => (
  style.preset === 'tiktok' ? { ...CLONE_BOX, 'background-color': style.background, padding: '0.08em 0.45em', 'border-radius': '0.28em' } : {}
);

/** What renderRichText needs of a DOM node (HTMLElement has it). */
export interface RichTextNode<N> {
  style: { setProperty: (name: string, value: string) => void };
  textContent: string | null;
  append: (...nodes: N[]) => void;
}

const styled = <N extends RichTextNode<N>>(node: N, css: CssDeclarations): N => {
  for (const [name, value] of Object.entries(css)) node.style.setProperty(name, value);
  return node;
};

/**
 * Draws the text in `container` (its children are replaced). Variables are filled with `resolve` and
 * set as text, never as HTML.
 */
export const renderRichText = <N extends RichTextNode<N>>(
  container: { ownerDocument: { createElement: (tag: 'div' | 'span' | 'br') => N }; replaceChildren: (...nodes: N[]) => void },
  lines: RichTextLine[],
  style: TextStyle,
  resolve: (name: string) => string,
  scale = 1,
): void => {
  const create = (tag: 'div' | 'span' | 'br') => container.ownerDocument.createElement(tag);
  const block = styled(create('div'), blockCss(style, scale));
  for (const line of lines) {
    const row = create('div');
    const content = styled(create('span'), lineCss(style));
    let written = false;
    for (const piece of line) {
      const span = styled(create('span'), markCss(piece));
      span.textContent = 'variable' in piece ? resolve(piece.variable) : piece.text;
      written ||= !!span.textContent;
      content.append(span);
    }
    // An empty line keeps its height.
    if (!written) content.append(create('br'));
    row.append(content);
    block.append(row);
  }
  container.replaceChildren(block);
};

/** Reads a stored style, filling what is missing with the defaults (the server already validated it). */
export const textStyleOf = (raw: unknown): TextStyle => {
  const style = raw && typeof raw === 'object' ? raw as Partial<TextStyle> : {};
  return { ...DEFAULT_TEXT_STYLE, ...style };
};

/** Reads stored lines (the server already validated them). */
export const richTextOf = (raw: unknown): RichTextLine[] => (Array.isArray(raw) ? raw as RichTextLine[] : []);
