import { describe, expect, it } from 'vitest';
import * as contracts from '@runge-bot/contracts/overlayText';
import * as core from '@runge-bot/core/useCases/overlayText';
import { endpointResponsePaths } from '@runge-bot/core/useCases/overlay';

const STYLE = { ...contracts.DEFAULT_TEXT_STYLE };

describe('rich text rules', () => {
  it('are the same in the core and in the contracts the panel and the overlay use', () => {
    expect(core.TEXT_PRESETS).toEqual(contracts.TEXT_PRESETS);
    expect(core.TEXT_FONTS).toEqual(Object.keys(contracts.TEXT_FONTS));
    expect(core.TEXT_ALIGNS).toEqual(contracts.TEXT_ALIGNS);
    for (const limit of ['MIN_TEXT_SIZE', 'MAX_TEXT_SIZE', 'MAX_TEXT_LINES', 'MAX_TEXT_PIECES', 'MAX_RICH_TEXT_LENGTH'] as const) {
      expect(core[limit], limit).toBe(contracts[limit]);
    }
    expect(core.normalizeTextStyle(contracts.DEFAULT_TEXT_STYLE)).toEqual(contracts.DEFAULT_TEXT_STYLE);
    // What the panel writes from plain text is what the core accepts.
    const lines = contracts.richTextFromPlain('Hola {USER.displayName}\n\n{DATA.user_name}!');
    expect(core.normalizeRichText(lines)).toEqual(lines);
  });

  it('keeps marks and lowercases colors', () => {
    expect(core.normalizeRichText([
      [{ text: 'Hola ', bold: true, italic: false, color: '#FF0000' }, { variable: 'DATA.user_name', underline: true, strike: true, background: '#00000080' }],
      [],
    ])).toEqual([
      [{ text: 'Hola ', bold: true, color: '#ff0000' }, { variable: 'DATA.user_name', underline: true, strike: true, background: '#00000080' }],
      [],
    ]);
  });

  it.each([
    [[], 'require 1 to'],
    [[[{ text: '   ' }]], 'require 1 to'],
    ['hola', '1 to 100 lines'],
    [['hola'], 'list of pieces'],
    [[[{ text: '' }]], 'needs text'],
    [[[{ text: 'a\nb' }]], 'needs text'],
    [[[{ variable: 'user' }]], 'not a variable name'],
    [[[{ variable: 'DATA' }]], '{DATA} needs a field'],
    [[[{ variable: 'ENDPOINT_RESPONSE' }]], '{ENDPOINT_RESPONSE.data.0.id}'],
    [[[{ variable: 'USER.name', text: 'x' }]], 'either text or a variable'],
    [[[{ text: 'x', bold: 'yes' }]], 'bold must be true or false'],
    [[[{ text: 'x', color: 'red' }]], 'color like #ff8800'],
    [[[{ text: 'x', href: 'https://example.test' }]], 'href is not valid'],
    [[[{ text: 'x'.repeat(2001) }]], 'require 1 to 2000'],
    [Array.from({ length: 101 }, () => [{ text: 'x' }]), '1 to 100 lines'],
    [[Array.from({ length: 1001 }, () => ({ text: 'x' }))], 'at most 1000 pieces'],
  ])('rejects the text %#', (lines, message) => {
    expect(() => core.normalizeRichText(lines)).toThrow(message);
  });

  it.each([
    [undefined, 'need a style'],
    [{ ...STYLE, shadow: true }, 'shadow is not a text style'],
    [{ ...STYLE, preset: 'neon' }, 'style is one of'],
    [{ ...STYLE, font: 'papyrus' }, 'font is one of'],
    [{ ...STYLE, size: 7 }, 'size is a whole number'],
    [{ ...STYLE, size: 40.5 }, 'size is a whole number'],
    [{ ...STYLE, align: 'justify' }, 'alignment is one of'],
    [{ ...STYLE, color: 'white' }, 'text color must be'],
    [{ ...STYLE, outline: undefined }, 'text outline must be'],
  ])('rejects the style %#', (style, message) => {
    expect(() => core.normalizeTextStyle(style)).toThrow(message);
  });
});

describe('rich text drawing', () => {
  it('reads variables as plain text for TTS and the length', () => {
    const lines: contracts.RichTextLine[] = [[{ text: 'Hola ', bold: true }, { variable: 'USER.displayName' }], [], [{ text: 'chau' }]];
    expect(contracts.richTextPlain(lines, (name) => (name === 'USER.displayName' ? 'Ana' : ''))).toBe('Hola Ana\n\nchau');
  });

  it('gives each preset its look', () => {
    expect(contracts.blockCss({ ...STYLE, preset: 'box' })).toMatchObject({ 'background-color': STYLE.background });
    expect(contracts.blockCss({ ...STYLE, preset: 'outline', size: 50 }, 0.5)).toMatchObject({ '-webkit-text-stroke': `3px ${STYLE.outline}`, 'font-size': '25px' });
    expect(contracts.lineCss({ ...STYLE, preset: 'tiktok' })).toMatchObject({ 'background-color': STYLE.background, 'box-decoration-break': 'clone' });
    expect(contracts.lineCss(STYLE)).toEqual({});
    expect(contracts.markCss({ underline: true, strike: true })).toEqual({ 'text-decoration': 'underline line-through' });
  });
});

describe('endpointResponsePaths', () => {
  const command = (response: string, request = false) => ({ definition: { response, ...(request ? { request: { url: 'https://api.example/x' } } : {}) } }) as never;

  it('lists the ENDPOINT_RESPONSE fields of the command, or of the commands it calls when it has no request', () => {
    const commands: Record<string, ReturnType<typeof command>> = {
      clip: command('{ENDPOINT_RESPONSE.data.0.url} - {ENDPOINT_RESPONSE.data.0.id}', true),
      wrap: command('{command=(!clip)} y {command=(!deep)}'),
      top: command('{command=(!wrap)}'),
      deep: command('{command=(!deeper)}'),
      deeper: command('{command=(!deepest)}'),
      deepest: command('{ENDPOINT_RESPONSE.far}', true),
      loop: command('{command=(!loop)}'),
    };
    const find = (alias: string) => commands[alias];
    expect(endpointResponsePaths(commands.clip, find)).toEqual(['data.0.id', 'data.0.url']);
    expect(endpointResponsePaths(commands.wrap, find)).toEqual(['data.0.id', 'data.0.url', 'far']);
    // Three calls down at most: !deepest is four calls away from !top.
    expect(endpointResponsePaths(commands.top, find)).toEqual(['data.0.id', 'data.0.url']);
    expect(endpointResponsePaths(commands.deep, find)).toEqual(['far']);
    // A command with its own request reports only its own answer.
    expect(endpointResponsePaths(command('{ENDPOINT_RESPONSE.own} {command=(!clip)}', true), find)).toEqual(['own']);
    expect(endpointResponsePaths(commands.loop, find)).toEqual([]);
  });
});
