import { describe, expect, it } from 'vitest';
import { RECIPES } from '../../apps/web/src/docs/recipes';
import { twitchPresets } from '../../apps/web/src/content/commands/twitchPresets';
import { scanJsonTemplate, scanTemplate, type TemplateSyntax } from '../../apps/web/src/content/template/templateSyntax';

/** Each token as type:text, without the punctuation. */
const parts = (source: string, { tokens } = scanTemplate(source)): string[] => (
  tokens.filter(({ type }) => type !== 'punctuation').map(({ from, to, type }) => `${type}:${source.slice(from, to)}`)
);
const errors = (source: string, { errors: found } = scanTemplate(source)): string[] => found.map(({ from, to, type }) => `${type}:${from}:${source.slice(from, to)}`);

const expectOrdered = ({ tokens }: TemplateSyntax) => tokens.forEach(({ from, to }, index) => {
  expect(to).toBeGreaterThan(from);
  if (index > 0) expect(from).toBeGreaterThanOrEqual(tokens[index - 1]!.to);
});

describe('template syntax', () => {
  it('leaves plain text alone', () => {
    expect(scanTemplate('Hola :) } it\'s 5 / 3, !dice')).toEqual({ tokens: [], pairs: [], errors: [], expressions: [] });
  });

  it('tells variables, functions, operators, and numbers apart, nested too', () => {
    const source = 'Hola {if=({random=(1,10)} >= 5 / {USER.displayName} gana / "a / b")}!';
    expect(parts(source)).toEqual([
      'function:if', 'function:random', 'number:1', 'number:10', 'operator:>=', 'number:5', 'variable:USER.displayName', 'string:"a / b"',
    ]);
    expect(errors(source)).toEqual([]);
    expectOrdered(scanTemplate(source));
  });

  it('marks the called command and the variables in its arguments', () => {
    expect(parts('{command=(!saludo {VALUE})}')).toEqual(['function:command', 'command:!saludo', 'variable:VALUE']);
    expect(parts('{command=(!score {"name": "{VALUE}"})}')).toEqual(['function:command', 'command:!score', 'string:"name"', 'string:"', 'variable:VALUE', 'string:"']);
  });

  it('reads the path of a list with a variable inside', () => {
    expect(parts('{LIST.cola.find({USER.username}).value}')).toEqual(['variable:LIST.cola.find', 'variable:USER.username', 'variable:.value']);
  });

  it('pairs every brace and parenthesis', () => {
    expect(scanTemplate('{math=((1 + 2) * 3)}').pairs.sort((a, b) => a[0] - b[0])).toEqual([[0, 19], [6, 18], [7, 13]]);
  });

  it('points to what never closes, and to functions that do not exist', () => {
    expect(errors('Hola {USER.username')).toEqual(['unclosed:5:{']);
    expect(errors('{if=(1 == 1 / a / b}')).toEqual(['unclosed:4:(']);
    expect(errors('{if=(1 == 1 / it\'s / no)}')).toEqual(['unclosed:0:{', 'unclosedQuote:16:\'', 'unclosed:4:(']);
    expect(errors('{rnadom=(1,6)}')).toEqual(['unknownFunction:1:rnadom']);
    expect(errors('{random=(1,6) x}')).toEqual(['afterFunction:14:x']);
  });

  it('reads a JSON body: only its texts are templates', () => {
    const source = '{ "city": "Hola {city}", "n": 3, "list": ["{if=(\\"a\\" == \\"b\\" / 1 / 2)}"] }';
    const syntax = scanJsonTemplate(source);
    expect(parts(source, syntax)).toEqual([
      'property:"city"', 'string:"Hola ', 'variable:city', 'string:"', 'property:"n"', 'number:3', 'property:"list"',
      'string:"', 'function:if', 'string:\\"a\\"', 'string: ', 'operator:==', 'string: ', 'string:\\"b\\"', 'string: ', 'string: 1 ', 'string: 2', 'string:"',
    ]);
    expect(errors(source, syntax)).toEqual([]);
    expectOrdered(syntax);
    expect(errors('{ "city": "{city" ', scanJsonTemplate('{ "city": "{city" '))).toEqual(['unclosed:11:{', 'unclosed:0:{']);
  });

  it('finds nothing wrong in what the documentation and the presets write', () => {
    const commands = (['es', 'en'] as const).flatMap((language) => twitchPresets(language)).flatMap(({ command, subcommands }) => [command, ...subcommands]);
    expect(commands.length).toBeGreaterThan(20);
    const presetTexts = commands.flatMap(({ definition: { response, request } }) => [response, request?.url, request?.error].map((text) => String(text ?? '')));
    for (const { definition: { request } } of commands) {
      if (!request?.body) continue;
      const body = JSON.stringify(request.body, null, 2);
      expect(errors(body, scanJsonTemplate(body)), body).toEqual([]);
    }
    const texts = RECIPES.flatMap(({ content }) => [content.es, content.en]).flatMap(({ steps }) => steps).flatMap((step) => {
      switch (step.kind) {
      case 'command': return [step.response, step.request?.url ?? '', step.request?.error ?? '', ...Object.values(step.request?.headers ?? {})];
      case 'event': case 'timer': return [step.action];
      case 'list': return [step.expiration?.action ?? ''];
      default: return [];
      }
    });
    expect(texts.length).toBeGreaterThan(20);
    for (const text of [...presetTexts, ...texts]) {
      expect(errors(text), text).toEqual([]);
      expectOrdered(scanTemplate(text));
    }
  });
});
