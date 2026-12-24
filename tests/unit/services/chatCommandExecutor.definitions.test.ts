import { describe, expect, it } from 'vitest';


import {
  ChatCommandDefinition,
  ChatCommandRequest,
  getChatCommandArgumentNames,
  getChatCommandBodyDefaultValues,
  getChatCommandPositionalArgumentNames,
  parseChatCommandArguments,
  parseChatCommandDefinition,
  parseChatCommandRequestDirective,
  splitTopLevelCommandSections,
  validateChatCommandDefinition,
} from '@runge-bot/core/services/chatCommandExecutor';

const request = (overrides: Partial<ChatCommandRequest> = {}): ChatCommandRequest => ({
  method: 'GET',
  url: 'https://api.example.com/items',
  headers: {},
  error: 'The request failed.',
  ...overrides,
});

describe('splitTopLevelCommandSections', () => {
  it('splits on / outside parentheses and quotes, trimming sections', () => {
    expect(splitTopLevelCommandSections(' a / {if=(1 == 1 / x / y)} / "c / d" / e=\'f/g\' ')).toEqual([
      'a',
      '{if=(1 == 1 / x / y)}',
      '"c / d"',
      'e=\'f/g\'',
    ]);
  });

  it('only opens quotes at the start of a section, after = or after (', () => {
    expect(splitTopLevelCommandSections('it\'s / fine')).toEqual(['it\'s', 'fine']);
  });

  it('handles escaped quotes inside quoted values', () => {
    expect(splitTopLevelCommandSections('"a \\" / b" / c')).toEqual(['"a \\" / b"', 'c']);
  });

  it('rejects unbalanced parentheses and quotes', () => {
    expect(() => splitTopLevelCommandSections('a ) b')).toThrow('unexpected closing parenthesis');
    expect(() => splitTopLevelCommandSections('(a / b')).toThrow('unclosed quote or parenthesis');
    expect(() => splitTopLevelCommandSections('"a / b')).toThrow('unclosed quote or parenthesis');
  });
});

describe('argument names', () => {
  const definition: ChatCommandDefinition = {
    response: 'Hola {name} {USER.username} {extra}',
    optionalArguments: ['extra'],
    request: request({
      method: 'POST',
      url: 'https://api.example.com/{city}?id={TWITCH_BROADCASTER_ID}',
      body: { title: '{title}', city: '{city}' },
      error: 'Fallo {reason}',
    }),
  };

  it('lists lowercase placeholders in order: URL, body, response, error, without variables', () => {
    expect(getChatCommandArgumentNames(definition)).toEqual(['city', 'title', 'name', 'extra', 'reason']);
  });

  it('positional names exclude optional arguments', () => {
    expect(getChatCommandPositionalArgumentNames(definition)).toEqual(['city', 'title', 'name', 'reason']);
  });

  it('a plain response without placeholders has no arguments', () => {
    expect(getChatCommandArgumentNames({ response: 'Hola {VALUE} {USER.username}' })).toEqual([]);
  });
});

describe('validateChatCommandDefinition', () => {
  it('accepts a plain response', () => {
    expect(() => validateChatCommandDefinition({ response: 'hola' })).not.toThrow();
  });

  it.each([
    [null, 'requires a response'],
    [{}, 'requires a response'],
    [{ response: 'x', extra: true }, 'requires a response'],
    [{ response: 'x'.repeat(4_001) }, 'Command template is too long.'],
    [{ response: '{a} {b}', argumentSeparator: 'ab' }, 'single space or symbol'],
    [{ response: '{a} {b}', argumentSeparator: '=' }, 'single space or symbol'],
    [{ response: '{a} {b}', argumentSeparator: '1' }, 'single space or symbol'],
    [{ response: '{a}', argumentSeparator: '|' }, 'require at least two arguments'],
    [{ response: '{a}', optionalArguments: ['A'] }, 'unique lowercase argument names'],
    [{ response: '{a}', optionalArguments: ['a', 'a'] }, 'unique lowercase argument names'],
    [{ response: '{a}', optionalArguments: 'a' }, 'unique lowercase argument names'],
  ])('rejects %j', (definition, message) => {
    expect(() => validateChatCommandDefinition(definition as unknown as ChatCommandDefinition)).toThrow(message);
  });

  it('accepts a space or a symbol separator with two or more arguments', () => {
    expect(() => validateChatCommandDefinition({ response: '{a} {b}', argumentSeparator: ' ' })).not.toThrow();
    expect(() => validateChatCommandDefinition({ response: '{a} {b}', argumentSeparator: '|' })).not.toThrow();
    expect(() => validateChatCommandDefinition({ response: '{a} {b}', argumentSeparator: ',' })).not.toThrow();
  });

  describe('requests', () => {
    const withRequest = (overrides: Partial<ChatCommandRequest>): ChatCommandDefinition => ({
      response: 'ok',
      request: request(overrides),
    });

    it('accepts a public HTTPS request with variables in the path and query', () => {
      expect(() => validateChatCommandDefinition(withRequest({
        url: 'https://api.example.com/users/{user}?client={TWITCH_APP_CLIENT_ID}',
        headers: { Authorization: 'Bearer {TWITCH_USER_ACCESS_TOKEN}', 'Client-Id': '{TWITCH_APP_CLIENT_ID}' },
      }))).not.toThrow();
    });

    it.each([
      ['http://api.example.com', 'Endpoints only support public HTTPS URLs.'],
      ['https://localhost/x', 'Endpoints only support public HTTPS URLs.'],
      ['https://app.localhost/x', 'Endpoints only support public HTTPS URLs.'],
      ['https://printer.local/x', 'Endpoints only support public HTTPS URLs.'],
      ['https://service.internal/x', 'Endpoints only support public HTTPS URLs.'],
      ['https://127.0.0.1/x', 'Endpoints only support public HTTPS URLs.'],
      ['https://[::1]/x', 'Endpoints only support public HTTPS URLs.'],
      ['https://[fd00::1]/x', 'Endpoints only support public HTTPS URLs.'],
      ['https://[::ffff:127.0.0.1]/x', 'Endpoints only support public HTTPS URLs.'],
      ['https://localhost./x', 'Endpoints only support public HTTPS URLs.'],
      ['https://127.1/x', 'Endpoints only support public HTTPS URLs.'],
      ['https://user:pass@api.example.com/x', 'Endpoints only support public HTTPS URLs.'],
      ['https://api.example.com/x#frag', 'Endpoints only support public HTTPS URLs.'],
      ['https://{host}.example.com/x', 'Endpoint URL host cannot contain template variables.'],
      ['https://api.example.com/?t={TWITCH_BOT_ACCESS_TOKEN}', 'Endpoint credentials must not be sent in the URL.'],
      ['https://api.example.com/?k={API_KEY}', 'Endpoint credentials must not be sent in the URL.'],
      ['not a url', 'Endpoint requires a valid HTTPS URL.'],
    ])('rejects the URL %s', (url, message) => {
      expect(() => validateChatCommandDefinition(withRequest({ url }))).toThrow(message);
    });

    it('rejects unsupported methods and incomplete requests', () => {
      expect(() => validateChatCommandDefinition(withRequest({ method: 'HEAD' as never })))
        .toThrow('Request method must be GET, POST, PUT, PATCH, or DELETE.');
      expect(() => validateChatCommandDefinition(withRequest({ error: '   ' })))
        .toThrow('error template of up to 1000 characters');
      expect(() => validateChatCommandDefinition({ response: 'x', request: { url: 'https://a.example.com' } as never }))
        .toThrow('Command request is incomplete.');
      expect(() => validateChatCommandDefinition({ response: 'x', request: { ...request(), timeout: 1 } as never }))
        .toThrow('Command request is incomplete.');
    });

    it.each([
      [{ Host: 'evil.example.com' }, 'Request header "Host" is not allowed.'],
      [{ 'Content-Length': '1' }, 'Request header "Content-Length" is not allowed.'],
      [{ 'Bad Header': 'x' }, 'Request header "Bad Header" is not allowed.'],
      [{ 'X-Test': 'a\r\nInjected: yes' }, 'Request header "X-Test" is not allowed.'],
      [{ Authorization: 'Bearer hardcoded' }, 'Request Authorization must use a declared sensitive variable.'],
      [{ Authorization: '{TWITCH_APP_CLIENT_ID}' }, 'Request Authorization must use a declared sensitive variable.'],
      [{ 'X-Client': 'TWITCH_APP_CLIENT_ID' }, 'Declared chat command variables must use braced placeholders.'],
    ])('rejects the headers %j', (headers, message) => {
      expect(() => validateChatCommandDefinition(withRequest({ headers }))).toThrow(message);
    });

    it('keeps secrets out of request bodies', () => {
      expect(() => validateChatCommandDefinition(withRequest({ method: 'POST', body: { token: '{TWITCH_BOT_ACCESS_TOKEN}' } })))
        .toThrow('Sensitive variables cannot be placed in request bodies.');
      expect(() => validateChatCommandDefinition(withRequest({ method: 'POST', body: { key: '{MY_SECRET}' } })))
        .toThrow('Sensitive variables cannot be placed in request bodies.');
    });

    it('only accepts {command=(!alias ...)} command references in bodies', () => {
      expect(() => validateChatCommandDefinition(withRequest({ method: 'POST', body: { a: '{command=(!other x)}' } }))).not.toThrow();
      expect(() => validateChatCommandDefinition(withRequest({ method: 'POST', body: { a: '{command=other}' } })))
        .toThrow('Use {command=(!alias ...)} for request body command references.');
      expect(() => validateChatCommandDefinition(withRequest({ method: 'POST', body: { a: { $command: '!x' } } })))
        .toThrow('Use {command=(!alias ...)} for request body command references.');
    });

    it('limits the body size', () => {
      expect(() => validateChatCommandDefinition(withRequest({ method: 'POST', body: { a: 'x'.repeat(70_000) } })))
        .toThrow('Request body is too large.');
    });
  });
});

describe('parseChatCommandDefinition', () => {
  it('parses and validates a stored definition', () => {
    expect(parseChatCommandDefinition('{"response":"hola {name}"}')).toEqual({ response: 'hola {name}' });
  });

  it('reports invalid JSON and invalid definitions', () => {
    expect(() => parseChatCommandDefinition('{nope')).toThrow('Stored command definition contains invalid JSON.');
    expect(() => parseChatCommandDefinition('{"text":"x"}')).toThrow('requires a response');
  });
});

describe('parseChatCommandRequestDirective', () => {
  it('builds a GET request with the default error message', () => {
    expect(parseChatCommandRequestDirective('url=(https://api.example.com/users/{user} get response="Hola {ENDPOINT_RESPONSE.name}")'))
      .toEqual({
        response: 'Hola {ENDPOINT_RESPONSE.name}',
        request: {
          method: 'GET',
          url: 'https://api.example.com/users/{user}',
          headers: {},
          error: 'The request failed.',
        },
      });
  });

  it('keeps the headers as they are written: the Bearer scheme is up to who writes them', () => {
    const definition = parseChatCommandRequestDirective(
      'url=(https://api.example.com/x GET headers={Authorization="Bearer {TWITCH_USER_ACCESS_TOKEN}", Client-Id="{TWITCH_APP_CLIENT_ID}"} response="ok")',
    );
    expect(definition.request?.headers).toEqual({
      Authorization: 'Bearer {TWITCH_USER_ACCESS_TOKEN}',
      'Client-Id': '{TWITCH_APP_CLIENT_ID}',
    });
    expect(parseChatCommandRequestDirective(
      'url=(https://api.example.com/x GET headers={Authorization={TWITCH_USER_ACCESS_TOKEN}} response="ok")',
    ).request?.headers).toEqual({ Authorization: '{TWITCH_USER_ACCESS_TOKEN}' });
  });

  it('parses body values: text, numbers, booleans, null, arrays, objects, and shorthand fields', () => {
    const definition = parseChatCommandRequestDirective(
      'url=(https://api.example.com/x POST body={title={VALUE}, count=3, ratio=-1.5, on=true, off=FALSE, none=null, '
      + 'tags=[a, "b c", 2], nested={inner="deep text"}, name, ref={command=(!other {name})}, '
      + 'expr={math=(1 + 2)}} response="Saved" error="Failed: {ENDPOINT_ERROR.status}")',
    );
    expect(definition.request).toEqual({
      method: 'POST',
      url: 'https://api.example.com/x',
      headers: {},
      body: {
        title: '{VALUE}',
        count: 3,
        ratio: -1.5,
        on: true,
        off: false,
        none: null,
        tags: ['a', 'b c', 2],
        nested: { inner: 'deep text' },
        name: '{name}',
        ref: '{command=(!other {name})}',
        expr: '{math=(1 + 2)}',
      },
      error: 'Failed: {ENDPOINT_ERROR.status}',
    });
  });

  it('reads optional arguments and the separator', () => {
    const definition = parseChatCommandRequestDirective(
      'url=(https://api.example.com/{a} GET optional=c,B separator=" " response="{a} {b} {c}")',
    );
    expect(definition.optionalArguments).toEqual(['c', 'b']);
    expect(definition.argumentSeparator).toBe(' ');
  });

  it.each([
    ['https://api.example.com GET response="x"', 'Requests must be declared with url=(...).'],
    ['url=(https://api.example.com response="x")', 'Requests must start with an HTTPS URL followed by a method.'],
    ['url=(http://api.example.com GET response="x")', 'Requests must start with an HTTPS URL followed by a method.'],
    ['url=(https://api.example.com GET)', 'Requests require a response template.'],
    ['url=(https://api.example.com GET timeout=5 response="x")', 'Request attribute "timeout" is not supported.'],
    ['url=(https://api.example.com GET response="x" response="y")', 'Endpoint attribute "response" is duplicated.'],
    ['url=(https://api.example.com GET response="unterminated)', 'unterminated quoted value'],
    ['url=(https://api.example.com GET garbage response="x")', 'Endpoint attributes must use key=value syntax.'],
    ['url=(https://api.example.com GET headers={X-A} response="x")', 'Endpoint headers require explicit values.'],
    ['url=(https://api.example.com GET headers=[a] response="x")', 'Endpoint headers must be written as an object.'],
    ['url=(https://api.example.com POST body={a=1, a=2} response="x")', 'Endpoint body field "a" is duplicated.'],
    ['url=(https://api.example.com POST body={a=} response="x")', 'Endpoint directive values cannot be empty.'],
    ['url=(https://api.example.com POST body={a=1,,b=2} response="x")', 'Endpoint body cannot contain empty fields.'],
    ['url=(https://api.example.com POST body={1a=1} response="x")', 'Endpoint body contains an invalid field name.'],
    ['url=(https://api.example.com POST body={a=[1,,2]} response="x")', 'Endpoint arrays cannot contain empty values.'],
    ['url=(https://api.example.com POST body={a={b=1] response="x")', 'mismatched braces'],
    ['url=(https://api.example.com POST body={a={command=(nope)}} response="x")', 'Use {command=(!alias ...)}'],
  ])('rejects %s', (directive, message) => {
    expect(() => parseChatCommandRequestDirective(directive)).toThrow(message);
  });
});

describe('parseChatCommandArguments', () => {
  it('ignores the input when the command has no arguments', () => {
    expect(parseChatCommandArguments({ response: 'hola' }, 'lo que sea / x=1')).toEqual({});
  });

  it('takes the whole input as the first argument', () => {
    expect(parseChatCommandArguments({ response: 'Hola {name}' }, '  Juan   Pérez ')).toEqual({ name: 'Juan Pérez' });
  });

  it('reads later arguments as name=value sections', () => {
    expect(parseChatCommandArguments({ response: '{a} {b} {c}' }, 'uno / b=dos / C="tres, cuatro"'))
      .toEqual({ a: 'uno', b: 'dos', c: 'tres, cuatro' });
  });

  it('keeps commas as text: lists are built with split', () => {
    expect(parseChatCommandArguments({ response: '{tags}' }, 'a, b ,c')).toEqual({ tags: 'a, b ,c' });
    expect(parseChatCommandArguments({ response: '{a} {b}' }, 'x / b=y,z')).toEqual({ a: 'x', b: 'y,z' });
  });

  it('unescapes quotes inside quoted values', () => {
    expect(parseChatCommandArguments({ response: '{a} {b}' }, 'x / b="dijo \\"hola\\""')).toEqual({ a: 'x', b: 'dijo "hola"' });
  });

  it('splits positional values with the separator', () => {
    const definition: ChatCommandDefinition = { response: '{a} {b} {c}', argumentSeparator: '|' };
    expect(parseChatCommandArguments(definition, 'uno | dos|tres')).toEqual({ a: 'uno', b: 'dos', c: 'tres' });
    expect(parseChatCommandArguments(definition, 'uno||tres')).toEqual({ a: 'uno', c: 'tres' });
    expect(() => parseChatCommandArguments(definition, '1|2|3|4')).toThrow('too many positional arguments');
  });

  it('splits on any run of whitespace with the space separator', () => {
    const definition: ChatCommandDefinition = { response: '{a} {b}', argumentSeparator: ' ' };
    expect(parseChatCommandArguments(definition, '  uno    dos ')).toEqual({ a: 'uno', b: 'dos' });
  });

  it('still accepts name=value input when a separator is configured', () => {
    const definition: ChatCommandDefinition = { response: '{a} {b}', argumentSeparator: '|' };
    expect(parseChatCommandArguments(definition, 'b=2 / a=1')).toEqual({ a: '1', b: '2' });
  });

  it('validates arguments', () => {
    const definition: ChatCommandDefinition = { response: '{a} {b}' };
    expect(() => parseChatCommandArguments(definition, 'x / a=y')).toThrow('Command argument "a" is duplicated.');
    expect(() => parseChatCommandArguments(definition, 'x / not named')).toThrow('must use name=value and / separators');
    expect(() => parseChatCommandArguments(definition, 'x / b=')).toThrow('Command argument "b" is empty or too long.');
    expect(() => parseChatCommandArguments(definition, 'x'.repeat(501))).toThrow('Command argument "a" is empty or too long.');
    expect(() => parseChatCommandArguments({ response: '{a} {b}', argumentSeparator: '|' }, `${'x'.repeat(501)}|y`))
      .toThrow('Command argument is too long.');
  });
});

describe('getChatCommandBodyDefaultValues', () => {
  const definition: ChatCommandDefinition = {
    response: 'ok',
    request: request({ method: 'POST', body: { Region: '{region}', name: '{name}', tag: '{tag}' } }),
  };

  it('assigns values to the given body field and the ones after it', () => {
    expect(getChatCommandBodyDefaultValues(definition, 'region', ['las', ['a', ' b '], 'x'])).toEqual({
      region: 'las',
      name: ['a', 'b'],
      tag: 'x',
    });
    expect(getChatCommandBodyDefaultValues(definition, 'NAME', ['n'])).toEqual({ name: 'n' });
  });

  it('validates the target field and the number of values', () => {
    expect(() => getChatCommandBodyDefaultValues({ response: 'x' }, 'a', ['1'])).toThrow('need a command with a request and a body');
    expect(() => getChatCommandBodyDefaultValues(definition, 'missing', ['1'])).toThrow('The field "missing" is not in the request body.');
    expect(() => getChatCommandBodyDefaultValues(definition, 'tag', ['1', '2'])).toThrow('more default values than fields');
    expect(() => getChatCommandBodyDefaultValues(definition, 'tag', ['  '])).toThrow('The default value for "tag" is empty or not valid.');
  });
});
