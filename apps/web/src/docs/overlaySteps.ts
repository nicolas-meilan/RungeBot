import { DEFAULT_TEXT_STYLE, VARIABLE_NAME_PATTERN, type RichTextLine } from '@runge-bot/contracts/overlayText';
import type { OverlayElementStep } from './model';

/*
 * The overlay steps of the documentation as the panel's editor saves them, so the tests can store a
 * recipe's trigger with the real overlay service. Plain TypeScript, like the model.
 */

/** A written text as rich text lines: `{NAME}` with a variable's name becomes its chip, the rest stays text. */
export const textToLines = (text: string): RichTextLine[] => text.split('\n').map((line) => {
  const pieces: RichTextLine = [];
  let last = 0;
  for (const match of line.matchAll(/\{([^{}]+)\}/g)) {
    if (!VARIABLE_NAME_PATTERN.test(match[1]!)) continue;
    if (match.index > last) pieces.push({ text: line.slice(last, match.index) });
    pieces.push({ variable: match[1]! });
    last = match.index + match[0].length;
  }
  if (last < line.length) pieces.push({ text: line.slice(last) });
  return pieces;
});

/** The media type of a library file, by its extension. */
export const mediaTypeOf = (file: string): string => {
  const extension = file.split('.').at(-1)?.toLowerCase() ?? '';
  const types: Record<string, string> = {
    png: 'image/png', gif: 'image/gif', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
    mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac',
    mp4: 'video/mp4', webm: 'video/webm',
  };
  return types[extension] ?? 'application/octet-stream';
};

/** One element as the panel saves it; `assetIdOf` gives the library ID of a media element's file. */
export const toOverlayElement = (element: OverlayElementStep, assetIdOf: (file: string) => number) => {
  const base = { type: element.type, durationSeconds: element.duration, delaySeconds: element.delay ?? 0 };
  switch (element.type) {
  case 'media':
    return { ...base, assetId: assetIdOf(element.file ?? ''), config: element.volume === undefined ? {} : { volume: element.volume } };
  case 'text':
    return {
      ...base,
      config: {
        content: textToLines(element.text ?? ''),
        style: { ...DEFAULT_TEXT_STYLE, ...(element.style ? { preset: element.style } : {}), ...(element.size ? { size: element.size } : {}) },
        visible: element.visible ?? true,
        tts: element.tts ?? false,
        ttsVolume: element.ttsVolume ?? 100,
      },
    };
  case 'iframe':
    return { ...base, config: { url: element.url ?? '' } };
  }
};
