import { afterEach, describe, expect, it, vi } from 'vitest';

const randomInt = vi.hoisted(() => vi.fn());
vi.mock('crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('crypto')>();
  return { ...actual, default: actual, randomInt };
});

import {
  createCommandSideOutput,
  renderChatCommandTemplate as render,
  TemplateCommandResolver,
} from '@runge-bot/core/services/chatCommandExecutor';

const queueList = {
  queue: {
    ison: true,
    key: ['ana', 'beto', 'caro'],
    value: ['Ana', 'Beto', 'Caro'],
    points: [10, 'void', 30],
  },
};

afterEach(() => randomInt.mockReset());

describe('variables', () => {
  it('replaces runtime variables and nested paths', async () => {
    await expect(render('Hola {USER.displayName}, dijiste {VALUE}', {
      USER: { displayName: 'Ana' },
      VALUE: 'algo',
    })).resolves.toBe('Hola Ana, dijiste algo');
  });

  it('renders missing variables as empty text', async () => {
    await expect(render('[{MISSING}] [{USER.nope.deeper}]', { USER: {} })).resolves.toBe('[] []');
  });

  it('reads array items by index and projects a field over an array of objects', async () => {
    const context = { DATA: { items: [{ name: 'a' }, { other: 1 }, { name: 'c' }] } };
    await expect(render('{DATA.items.0.name} / {DATA.items.name}', context)).resolves.toBe('a / a, void, c');
  });

  it('never walks into prototype properties', async () => {
    await expect(render('[{DATA.__proto__}] [{DATA.constructor}] [{DATA.toString}]', { DATA: {} }))
      .resolves.toBe('[] [] []');
  });

  it('falls back to a command argument for a bare lowercase name', async () => {
    await expect(render('{city}', { ENDPOINT_ARGUMENT: { city: 'Rosario' } })).resolves.toBe('Rosario');
  });

  it('keeps literal JSON-looking expressions as text', async () => {
    await expect(render('{"a": {VALUE}}', { VALUE: 1 })).resolves.toBe('{"a": 1}');
  });
});

describe('output sanitization', () => {
  it('collapses whitespace, removes control characters, and collapses repeated @', async () => {
    await expect(render('  hola\u0007   @@@{VALUE}  ', { VALUE: '@ana' })).resolves.toBe('hola @ana');
  });

  it('cuts responses longer than 400 characters with an ellipsis', async () => {
    const rendered = await render('x'.repeat(450), {});
    expect(rendered).toHaveLength(400);
    expect(rendered.endsWith('...')).toBe(true);
  });

  it('rejects templates longer than 4000 characters', async () => {
    await expect(render('x'.repeat(4_001), {})).rejects.toThrow('Command template is too long.');
  });

  it('rejects unclosed expressions', async () => {
    await expect(render('hola {VALUE', {})).rejects.toThrow('Command template contains an unclosed expression.');
  });
});

describe('math', () => {
  it.each([
    ['{math=(2 + 3 * 4)}', '14'],
    ['{math=((2 + 3) * 4)}', '20'],
    ['{math=(10 / 4)}', '2.5'],
    ['{math=(-3 + +5 - -1)}', '3'],
    ['{math=(.5 * 4)}', '2'],
  ])('%s = %s', async (template, expected) => {
    await expect(render(template, {})).resolves.toBe(expected);
  });

  it('treats numeric text from arguments and variables as numbers', async () => {
    await expect(render('{math=({count} * 2 + {VALUE})}', { count: '15', VALUE: ' 3 ' })).resolves.toBe('33');
  });

  it('rejects division by zero, text values, and malformed expressions', async () => {
    await expect(render('{math=(1 / 0)}', {})).rejects.toThrow('Math expression cannot divide by zero.');
    await expect(render('{math=({VALUE} + 1)}', { VALUE: 'abc' })).rejects.toThrow('finite numeric values');
    await expect(render('{math=(1 +)}', {})).rejects.toThrow('Math expression contains an invalid value.');
    await expect(render('{math=((1 + 2)}', {})).rejects.toThrow('unclosed');
    await expect(render('{math=(1 2)}', {})).rejects.toThrow('Math expression is invalid');
  });
});

describe('random', () => {
  it('draws an integer in the inclusive range', async () => {
    randomInt.mockReturnValue(4);
    await expect(render('{random=(1,6)}', {})).resolves.toBe('4');
    expect(randomInt).toHaveBeenCalledWith(1, 7);
  });

  it('accepts numeric text as bounds', async () => {
    randomInt.mockReturnValue(2);
    await expect(render('{random=({min},{max})}', { min: '1', max: '3' })).resolves.toBe('2');
    expect(randomInt).toHaveBeenCalledWith(1, 4);
  });

  it('picks one value of a list, however long, with the same chance', async () => {
    const value = Array.from({ length: 2000 }, (_, index) => `viewer${index}`);
    randomInt.mockReturnValue(1234);
    await expect(render('{random=({LIST.raffle.value})}', { LIST: { raffle: { value } } })).resolves.toBe('viewer1234');
    expect(randomInt).toHaveBeenCalledWith(0, 2000);
  });

  it('picks nothing from a list that is empty or does not exist', async () => {
    const template = '{if=({LIST.raffle.value.0} == void / nobody / {random=({LIST.raffle.value})})}[{random=({LIST.raffle.value})}]';
    await expect(render(template, { LIST: { raffle: { value: [] } } })).resolves.toBe('nobody[]');
    await expect(render(template, { LIST: {} })).resolves.toBe('nobody[]');
    expect(randomInt).not.toHaveBeenCalled();
    await expect(render('{random=({VALUE})}', { VALUE: 'ana' })).rejects.toThrow('between two and twenty');
  });

  it('rejects inverted, fractional, or too wide ranges', async () => {
    await expect(render('{random=(6,1)}', {})).rejects.toThrow(/random ranges/);
    await expect(render('{random=(1.5,3)}', {})).rejects.toThrow(/random ranges/);
    await expect(render('{random=(0,1000001)}', {})).rejects.toThrow(/random ranges/);
  });

  it('picks one of the texts without percentages, all with the same chance', async () => {
    const template = '{random=(✅ Sí, no, "10:30", {USER.displayName})}';
    for (const [index, expected] of ['✅ Sí', 'no', '10:30', 'Ana'].entries()) {
      randomInt.mockReturnValue(index);
      await expect(render(template, { USER: { displayName: 'Ana' } })).resolves.toBe(expected);
      expect(randomInt).toHaveBeenLastCalledWith(0, 4);
    }
    randomInt.mockReturnValue(2);
    await expect(render('{random=(1,2,30)}', {})).resolves.toBe('30');
  });

  it('picks one of two texts, and keeps two numbers as a range', async () => {
    randomInt.mockReturnValue(1);
    await expect(render('{random=(✅ Sí,❌ No)}', {})).resolves.toBe('❌ No');
    await expect(render('{random=(si,no)}', {})).resolves.toBe('no');
    await expect(render('{random=({one},{other})}', { one: 'ana', other: 'beto' })).resolves.toBe('beto');
    expect(randomInt).toHaveBeenLastCalledWith(0, 2);
    await expect(render('{random=(1,sides)}', { ENDPOINT_ARGUMENT: { sides: '20' } })).resolves.toBe('1');
    expect(randomInt).toHaveBeenLastCalledWith(1, 21);
    await expect(render('{random=(1,{sides})}', { sides: 'hola' })).rejects.toThrow('two numbers or two texts');
  });

  it('picks weighted choices by percentage, with the last choice taking the rest', async () => {
    randomInt.mockReturnValue(99_999);
    await expect(render('{random=(raro:10,comun)}', {})).resolves.toBe('raro');
    randomInt.mockReturnValue(100_000);
    await expect(render('{random=(raro:10,comun)}', {})).resolves.toBe('comun');
    randomInt.mockReturnValue(999_999);
    await expect(render('{random=(a:30,b:30,c)}', {})).resolves.toBe('c');
    randomInt.mockReturnValue(450_000);
    await expect(render('{random=(a:30,b:30,c)}', {})).resolves.toBe('b');
  });

  it('validates weighted choices', async () => {
    await expect(render('{random=(a:60,b:40,c)}', {})).rejects.toThrow('must total less than 100');
    await expect(render('{random=(a:0,b)}', {})).rejects.toThrow('greater than 0 and at most 100');
    await expect(render('{random=(a:10,b,c)}', {})).rejects.toThrow('requires value:probability');
    await expect(render('{random=(a:10,b:10)}', {})).rejects.toThrow('receives the remaining probability');
    await expect(render(`{random=(${Array.from({ length: 21 }, (_, index) => `c${index}`).join(',')})}`, {}))
      .rejects.toThrow('between two and twenty choices');
  });
});

describe('if', () => {
  it('compares text ignoring case and surrounding spaces', async () => {
    await expect(render('{if=({VALUE} == "hola" / si / no)}', { VALUE: '  HOLA ' })).resolves.toBe('si');
    await expect(render('{if=({VALUE} != "hola" / si / no)}', { VALUE: 'chau' })).resolves.toBe('si');
  });

  it('compares numbers numerically', async () => {
    await expect(render('{if=({math=(2 + 2)} >= 4 / yes / no)}', {})).resolves.toBe('yes');
    await expect(render('{if=(9 < 10 / yes / no)}', {})).resolves.toBe('yes');
    await expect(render('{if=(10 <= 9 / yes / no)}', {})).resolves.toBe('no');
    await expect(render('{if=(10 > 9 / yes / no)}', {})).resolves.toBe('yes');
  });

  it('compares numeric text, such as arguments, as numbers', async () => {
    await expect(render('{if=({count} > 10 / many / few)}', { count: '15' })).resolves.toBe('many');
    await expect(render('{if=({a} < {b} / lower / higher)}', { a: '9', b: '10' })).resolves.toBe('lower');
    await expect(render('{if=({a} == 7 / same / different)}', { a: ' 7.0 ' })).resolves.toBe('same');
    await expect(render('{if=(1 == "1" / same / different)}', {})).resolves.toBe('same');
  });

  it('compares booleans with boolean text', async () => {
    await expect(render('{if=({USER.isSub} == true / Gracias! / Suscribite!)}', { USER: { isSub: true } }))
      .resolves.toBe('Gracias!');
    await expect(render('{if=({STREAM_IS_ONLINE} == "false" / off / on)}', { STREAM_IS_ONLINE: false }))
      .resolves.toBe('off');
  });

  it('tells whether a list is empty, and compares what is not in it', async () => {
    const lists = { LIST: { raffle: { value: ['ana', 'beto'] }, empty: { value: [] }, points: [{ key: 'ana', value: 12 }] } };
    const empty = (list: string) => `{if=({LIST.${list}.value} == void / empty / has)}`;
    await expect(render(`${empty('raffle')} ${empty('empty')} {if=(1 == 1 / "{if=( {LIST.raffle.value} != void / has )}" / no)}`.replace('/ has )', '/ has / empty )'), lists)).resolves.toBe('has empty has');
    await expect(render('{if=({LIST.raffle.value} == "ana" / a / b)}', lists)).rejects.toThrow(/cannot compare a whole list/);
    // Who is not there yet has less than any number.
    await expect(render('{if=({DATA.points} >= 10 / rich / poor)}', { DATA: {} })).resolves.toBe('poor');
    await expect(render('{if=({STREAM_IS_ONLINE} == void / unknown / known)}', { STREAM_IS_ONLINE: true })).resolves.toBe('known');
    await expect(render('{if=("" == 0 / same / other)}', {})).resolves.toBe('other');
  });

  it('treats missing values (undefined, null, void) as equal to each other and lower than anything', async () => {
    await expect(render('{if=({DATA.missing} == void / empty / full)}', { DATA: { missing: null } })).resolves.toBe('empty');
    await expect(render('{if=("void" < 1 / lower / higher)}', {})).resolves.toBe('lower');
  });

  it('returns branches as text: bare words are not variables, braces are', async () => {
    const context = { yes: 'NOT THIS', VALUE: 'from variable' };
    await expect(render('{if=(1 == 1 / yes / no)}', context)).resolves.toBe('yes');
    await expect(render('{if=(1 == 1 / {VALUE} / no)}', context)).resolves.toBe('from variable');
    await expect(render('{if=(1 == 1 / Thanks for subbing! / no)}', {})).resolves.toBe('Thanks for subbing!');
  });

  it('rejects malformed conditions and mixed types', async () => {
    // Nested as deep as a counter that is created or increased.
    expect(await render('{if=(1 == 1 / {if=(1 == 1 / {if=(1 == 1 / {if=(1 == 1 / {math=({math=(1 + 1)} + 1)} / no)} / no)} / no)} / no)}', {})).toBe('3');
    await expect(render('{if=(1 == 1 / only one branch)}', {})).rejects.toThrow('if requires a condition');
    await expect(render('{if=(1 / a / b)}', {})).rejects.toThrow('if conditions require a comparison operator.');
    await expect(render('{if=(1 == "hola" / a / b)}', {})).rejects.toThrow('of the same type');
  });
});

describe('text and list helpers', () => {
  it('joins arrays with a separator (join and separator are aliases)', async () => {
    await expect(render('{join=({LIST.queue.value}, " - ")}', { LIST: queueList })).resolves.toBe('Ana - Beto - Caro');
    await expect(render('{separator=({LIST.queue.value}, "|")}', { LIST: queueList })).resolves.toBe('Ana|Beto|Caro');
    await expect(render('{join=({VALUE}, "|")}', { VALUE: 'single' })).resolves.toBe('single');
  });

  it('splits text into an array', async () => {
    await expect(render('{split=({VALUE}, ";")}', { VALUE: 'a;b;c' })).resolves.toBe('a, b, c');
  });

  it('trims the split items, drops the empty ones, and gives nothing for empty text', async () => {
    await expect(render('{join=({split=({VALUE}, ",")}, "|")}', { VALUE: ' a , b,,c, ' })).resolves.toBe('a|b|c');
    await expect(render('[{split=({VALUE}, ",")}]', { VALUE: ' , ' })).resolves.toBe('[]');
    await expect(render('{join=({split=({VALUE}, ",")}, "|")}', { VALUE: ['x', 'y'] })).resolves.toBe('x|y');
  });

  it('requires a non-empty separator', async () => {
    await expect(render('{join=({VALUE}, "")}', { VALUE: 'x' })).rejects.toThrow('non-empty string separator');
    await expect(render('{join=({VALUE})}', { VALUE: 'x' })).rejects.toThrow('require a value and a separator');
  });

  it('truncates by code points', async () => {
    await expect(render('{truncate=({VALUE} / 3)}', { VALUE: '💻💻💻💻 extra' })).resolves.toBe('💻💻💻');
    await expect(render('{truncate=({VALUE} / {n})}', { VALUE: 'abcdef', n: '2' })).resolves.toBe('ab');
    await expect(render('{truncate=({VALUE} / -1)}', { VALUE: 'abc' })).rejects.toThrow('non-negative integer');
    await expect(render('{truncate=({VALUE})}', { VALUE: 'abc' })).rejects.toThrow('separated by /');
  });

  it('normalizes usernames and empties invalid ones', async () => {
    await expect(render('{username=({VALUE})}', { VALUE: '@Some_One' })).resolves.toBe('some_one');
    await expect(render('[{username=({VALUE})}]', { VALUE: 'not valid' })).resolves.toBe('[]');
  });

  it('sorts list values by another field, keeping missing values last', async () => {
    const context = { LIST: queueList };
    await expect(render('{sortlist=({LIST.queue.value}, {LIST.queue.points}, ", ", desc, number, numbered)}', context))
      .resolves.toBe('1. Caro, 2. Ana, 3. Beto');
    await expect(render('{sortlist=({LIST.queue.value}, {LIST.queue.points}, " ", asc, number)}', context))
      .resolves.toBe('Ana Caro Beto');
    await expect(render('{sortlist=({LIST.queue.value}, {LIST.queue.key}, ",", desc)}', context))
      .resolves.toBe('Caro,Beto,Ana');
  });

  it('treats a field no item has yet as an empty list', async () => {
    await expect(render('[{sortlist=({LIST.empty.value}, {LIST.empty.points}, ", ", asc)}]', { LIST: { empty: { ison: true } } }))
      .resolves.toBe('[]');
  });

  it('validates sortlist options', async () => {
    const context = { LIST: queueList };
    await expect(render('{sortlist=({LIST.queue.value}, ", ", asc)}', context)).rejects.toThrow('sortlist requires');
    await expect(render('{sortlist=({LIST.queue.value}, {LIST.queue.points}, ",", up)}', context)).rejects.toThrow('asc or desc');
    await expect(render('{sortlist=({LIST.queue.value}, {LIST.queue.points}, ",", asc, date)}', context)).rejects.toThrow('text or number');
    await expect(render('{sortlist=({LIST.queue.value}, {LIST.queue.points}, ",", asc, text, numbers)}', context)).rejects.toThrow('"numbered"');
    await expect(render('{sortlist=({LIST.queue.value}, {VALUE}, ",", asc)}', { ...context, VALUE: 'x' })).rejects.toThrow('equal length');
  });

  it('finds a list item by key, with a literal or a variable key', async () => {
    const context = { LIST: queueList, USER: { username: 'caro' } };
    await expect(render('{LIST.queue.find(beto).value}', context)).resolves.toBe('Beto');
    await expect(render('{LIST.queue.find({USER.username}).points}', context)).resolves.toBe('30');
    await expect(render('[{LIST.queue.find(nadie).value}]', context)).resolves.toBe('[]');
  });

  it('finds an item in an array of objects too', async () => {
    const context = { DATA: { rows: [{ key: 1, label: 'one' }, { key: 2, label: 'two' }] } };
    await expect(render('{DATA.rows.find(2).label}', context)).resolves.toBe('two');
  });
});

describe('command references', () => {
  it('fail without a resolver', async () => {
    await expect(render('{command=(!other)}', {})).rejects.toThrow('Command references are not available in this context.');
  });

  it('call the resolver with the lowercase alias and the raw arguments', async () => {
    const resolver = vi.fn<TemplateCommandResolver>(async (alias, rawArguments) => `<${alias}|${rawArguments}>`);
    await expect(render('A {command=(!Other {VALUE} / x=1)} B', { VALUE: 'v' }, resolver))
      .resolves.toBe('A <!other|{VALUE} / x=1> B');
    expect(resolver).toHaveBeenCalledWith('!other', '{VALUE} / x=1', expect.any(Function), { withEvent: false });
  });

  it('let the resolver render arguments in the current context', async () => {
    const resolver: TemplateCommandResolver = async (_alias, rawArguments, renderValue) => renderValue(rawArguments);
    await expect(render('{command=(!echo hola {VALUE})}', { VALUE: 'mundo' }, resolver)).resolves.toBe('hola mundo');
  });

  it('flag withevent calls', async () => {
    const resolver = vi.fn<TemplateCommandResolver>(async () => 'ok');
    await render('{withevent=(!tts hi)}', {}, resolver);
    expect(resolver).toHaveBeenCalledWith('!tts', 'hi', expect.any(Function), { withEvent: true });
  });

  it('require the !alias syntax', async () => {
    await expect(render('{command=(other)}', {}, vi.fn())).rejects.toThrow('{command=(!alias ...)} syntax');
  });

  it('silent runs its content and shows nothing', async () => {
    const resolver = vi.fn<TemplateCommandResolver>(async () => 'true');
    await expect(render('[{silent=({command=(!addlistitem q / x)})}]', {}, resolver)).resolves.toBe('[]');
    expect(resolver).toHaveBeenCalledTimes(1);
  });

  it('silent and delay fill the output they are given', async () => {
    const output = createCommandSideOutput();
    await expect(render('a{silent=(uno)}{silent=( )}b{delay=(10 / x/y {VALUE})}', { VALUE: 'z' }, undefined, output))
      .resolves.toBe('ab');
    expect(output).toEqual({ silent: ['uno'], delayed: [{ delaySeconds: 10, text: 'x/y z' }], discord: [] });
  });

  it('delay needs an output', async () => {
    await expect(render('{delay=(10 / x)}', {})).rejects.toThrow('delay is only available in command responses.');
  });

  it('can be used inside if conditions', async () => {
    const resolver: TemplateCommandResolver = async () => 'true';
    await expect(render('{if=({command=(!join)} == true / Entraste! / Ya estabas.)}', {}, resolver)).resolves.toBe('Entraste!');
  });
});

describe('evaluation limits', () => {
  it('stops templates with more than 200 operations', async () => {
    await expect(render('{VALUE}'.repeat(201), { VALUE: 'x' })).rejects.toThrow('Command template exceeded its evaluation limits.');
    await expect(render('{VALUE}'.repeat(200), { VALUE: 'x' })).resolves.toHaveLength(200);
  });

  it('stops templates nested too deeply', async () => {
    const nested = `${'{'.repeat(30)}VALUE${'}'.repeat(30)}`;
    await expect(render(nested, { VALUE: 'x' })).rejects.toThrow('Command template exceeded its evaluation limits.');
  });

  it('allows reasonable templates under the limits', async () => {
    await expect(render('{VALUE}'.repeat(50), { VALUE: 'x' })).resolves.toBe('x'.repeat(50));
  });
});

describe('letter case, count, and randomunique', () => {
  const context = { VALUE: 'Hola, Ñandú', LIST: queueList };

  it('changes the letter case of any text, commas and other functions included', async () => {
    await expect(render('{uppercase=({VALUE})}', context)).resolves.toBe('HOLA, ÑANDÚ');
    await expect(render('{lowercase=({uppercase=({VALUE})} YA)}', context)).resolves.toBe('hola, ñandú ya');
  });

  it('counts the values of a list, and none in a missing one', async () => {
    await expect(render('{count=({LIST.queue.value})} {count=({LIST.nope.value})} {count=({split=({VALUE}, ",")})}', context)).resolves.toBe('3 0 2');
    await expect(render('{if=({count=({LIST.queue.value})} > 2 / many / few)}', context)).resolves.toBe('many');
    await expect(render('{count=({VALUE})}', context)).rejects.toThrow('count requires one list');
  });

  it('never gives the same value twice in one text, then gives nothing, and starts over in the next', async () => {
    randomInt.mockReturnValue(0);
    const template = '{randomunique=({LIST.queue.value})}-{randomunique=({LIST.queue.value})}-{randomunique=({LIST.queue.value})}-{randomunique=({LIST.queue.value})}';
    await expect(render(template, context)).resolves.toBe('Ana-Beto-Caro-');
    await expect(render(template, context)).resolves.toBe('Ana-Beto-Caro-');
    await expect(render('{randomunique=(1,6)}', context)).rejects.toThrow('randomunique requires one list');
  });
});
