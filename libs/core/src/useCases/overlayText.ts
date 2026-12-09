import { OverlayError } from '../domain/overlay';

/*
 * The rich text of overlay text elements (`config.content` and `config.style`). The panel and the
 * overlay page share its shape and its drawing in libs/contracts/src/overlayText.ts; the core cannot
 * import it, so tests/unit/useCases/overlayText.test.ts checks that these rules match it.
 */

export const TEXT_PRESETS = ['classic', 'tiktok', 'outline', 'box'] as const;
export const TEXT_FONTS = ['sans', 'rounded', 'impact', 'serif', 'mono', 'comic'] as const;
export const TEXT_ALIGNS = ['left', 'center', 'right'] as const;
export const MIN_TEXT_SIZE = 8;
export const MAX_TEXT_SIZE = 300;
export const MAX_TEXT_LINES = 100;
export const MAX_TEXT_PIECES = 1000;
export const MAX_RICH_TEXT_LENGTH = 2000;

const COLOR = /^#[0-9a-f]{6}([0-9a-f]{2})?$/;
const VARIABLE_NAME = /^[A-Z][A-Z0-9_]*(?:\.[A-Za-z0-9_-]+)*$/;
const OPEN_VARIABLES = ['ENDPOINT_RESPONSE', 'DATA', 'EVENT'];
const FLAGS = ['bold', 'italic', 'underline', 'strike'] as const;
const STYLE_KEYS = ['preset', 'font', 'size', 'align', 'color', 'background', 'outline'] as const;

export type StoredRichTextPiece = Record<string, string | true>;
export type StoredTextStyle = Record<(typeof STYLE_KEYS)[number], string | number>;

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

const normalizeColor = (value: unknown, what: string): string => {
  const color = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!COLOR.test(color)) throw new OverlayError(`${what} must be a color like #ff8800 or #ff8800cc.`);
  return color;
};

const normalizePiece = (raw: unknown): { piece: StoredRichTextPiece; length: number } => {
  if (!isRecord(raw)) throw new OverlayError('Invalid piece of text.');
  const piece: StoredRichTextPiece = {};
  let length: number;
  if ('variable' in raw) {
    const name = raw.variable;
    if (typeof name !== 'string' || !VARIABLE_NAME.test(name) || name.length > 200) {
      throw new OverlayError(`"${String(name)}" is not a variable name.`);
    }
    if (OPEN_VARIABLES.includes(name)) throw new OverlayError(`{${name}} needs a field, like {${name === 'ENDPOINT_RESPONSE' ? 'ENDPOINT_RESPONSE.data.0.id' : `${name}.user_name`}}.`);
    if ('text' in raw) throw new OverlayError('A piece of text is either text or a variable.');
    piece.variable = name;
    length = name.length + 2;
  } else {
    if (typeof raw.text !== 'string' || !raw.text || raw.text.includes('\n')) throw new OverlayError('Each piece of text needs text without line breaks.');
    piece.text = raw.text;
    length = raw.text.length;
  }
  for (const flag of FLAGS) {
    if (raw[flag] === undefined || raw[flag] === false) continue;
    if (raw[flag] !== true) throw new OverlayError(`Text ${flag} must be true or false.`);
    piece[flag] = true;
  }
  if (raw.color !== undefined) piece.color = normalizeColor(raw.color, 'Text color');
  if (raw.background !== undefined) piece.background = normalizeColor(raw.background, 'Text background');
  const unknown = Object.keys(raw).find((key) => !['text', 'variable', ...FLAGS, 'color', 'background'].includes(key));
  if (unknown) throw new OverlayError(`${unknown} is not valid in a piece of text.`);
  return { piece, length };
};

/** Validates the lines of a text element: at least one character, at most MAX_RICH_TEXT_LENGTH as written. */
export const normalizeRichText = (raw: unknown): StoredRichTextPiece[][] => {
  if (!Array.isArray(raw) || raw.length > MAX_TEXT_LINES) throw new OverlayError(`Text elements have 1 to ${MAX_TEXT_LINES} lines.`);
  let length = Math.max(0, raw.length - 1);
  let pieces = 0;
  const lines = raw.map((line) => {
    if (!Array.isArray(line)) throw new OverlayError('Each line of text must be a list of pieces.');
    pieces += line.length;
    return line.map((rawPiece) => {
      const normalized = normalizePiece(rawPiece);
      length += normalized.length;
      return normalized.piece;
    });
  });
  if (pieces > MAX_TEXT_PIECES) throw new OverlayError(`A text has at most ${MAX_TEXT_PIECES} pieces.`);
  const written = lines.flat();
  if (!written.some((piece) => piece.variable || (typeof piece.text === 'string' && piece.text.trim()))) {
    throw new OverlayError(`Text elements require 1 to ${MAX_RICH_TEXT_LENGTH} characters.`);
  }
  if (length > MAX_RICH_TEXT_LENGTH) throw new OverlayError(`Text elements require 1 to ${MAX_RICH_TEXT_LENGTH} characters.`);
  return lines;
};

/** Validates the style of a text element; every key is required. */
export const normalizeTextStyle = (raw: unknown): StoredTextStyle => {
  if (!isRecord(raw)) throw new OverlayError('Text elements need a style.');
  const unknown = Object.keys(raw).find((key) => !(STYLE_KEYS as readonly string[]).includes(key));
  if (unknown) throw new OverlayError(`${unknown} is not a text style.`);
  const { preset, font, size, align } = raw;
  if (!(TEXT_PRESETS as readonly unknown[]).includes(preset)) throw new OverlayError(`The text style is one of ${TEXT_PRESETS.join(', ')}.`);
  if (!(TEXT_FONTS as readonly unknown[]).includes(font)) throw new OverlayError(`The text font is one of ${TEXT_FONTS.join(', ')}.`);
  if (typeof size !== 'number' || !Number.isInteger(size) || size < MIN_TEXT_SIZE || size > MAX_TEXT_SIZE) {
    throw new OverlayError(`The text size is a whole number from ${MIN_TEXT_SIZE} to ${MAX_TEXT_SIZE}.`);
  }
  if (!(TEXT_ALIGNS as readonly unknown[]).includes(align)) throw new OverlayError(`The text alignment is one of ${TEXT_ALIGNS.join(', ')}.`);
  return {
    preset: preset as string,
    font: font as string,
    size,
    align: align as string,
    color: normalizeColor(raw.color, 'The text color'),
    background: normalizeColor(raw.background, 'The text background'),
    outline: normalizeColor(raw.outline, 'The text outline'),
  };
};
