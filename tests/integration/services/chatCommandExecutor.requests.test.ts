import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bootSchemaOnly, createTestChannel, OWNER_ID, seedTwitchAccounts, getBootedRepos } from '../../helpers/app';

import { useMockNetwork } from '../../helpers/network';

vi.mock('../../../src/services/twitch/auth', () => ({
  getAccountTokens: vi.fn(async (_repos: unknown, account: { twitchId: string }) => (
    account.twitchId === '2002' ? { access_token: 'bot-token', refresh_token: 'bot-refresh' } : { access_token: 'user-token', refresh_token: 'user-refresh' }
  )),
}));

const network = useMockNetwork();

type Executor = typeof import('../../../src/services/chatCommandExecutor');
let executor: Executor;
// The channel whose accounts and user variables fill the request variables.
let channel: ReturnType<typeof createTestChannel>;

beforeEach(async () => {
  await bootSchemaOnly();
  await seedTwitchAccounts();
  const { getUserByTwitchId } = getBootedRepos().users;
  const { setUserVariable } = getBootedRepos().userVariables;
  const owner = (await getUserByTwitchId(OWNER_ID))!;
  await setUserVariable(owner.id, 'api key', 'secret-api-key');
  executor = await import('../../../src/services/chatCommandExecutor');
  channel = createTestChannel();
});

describe('GET requests', () => {
  it('encodes arguments in the URL and renders the response with ENDPOINT_RESPONSE', async () => {
    const seen: string[] = [];
    network.use(http.get('https://api.example.com/items/:id', ({ request }) => {
      seen.push(request.url);
      return HttpResponse.json({ name: 'Espada', stats: { power: 9 } });
    }));
    const definition = executor.parseChatCommandRequestDirective(
      'url=(https://api.example.com/items/{id}?by={TWITCH_BROADCASTER_ID} GET response="{ENDPOINT_RESPONSE.name} ({ENDPOINT_RESPONSE.stats.power}) para {USER.username}")',
    );

    await expect(executor.executeChatCommandDefinition(definition, 'a b&c', { runtimeContext: { USER: { username: 'ana' } }, channel }))
      .resolves.toBe('Espada (9) para ana');
    expect(seen).toEqual(['https://api.example.com/items/a%20b%26c?by=1001']);
  });

  it('sends Twitch tokens, client IDs, and user variables in headers', async () => {
    let headers: Headers | undefined;
    network.use(http.get('https://api.example.com/me', ({ request }) => {
      headers = request.headers;
      return HttpResponse.json({ ok: true });
    }));
    const definition = executor.parseChatCommandRequestDirective(
      'url=(https://api.example.com/me GET headers={Authorization={TWITCH_USER_ACCESS_TOKEN}, Client-Id={TWITCH_APP_CLIENT_ID}, X-Api-Key={API_KEY}} response="ok")',
    );

    await expect(executor.executeChatCommandDefinition(definition, '', { channel })).resolves.toBe('ok');
    expect(headers?.get('authorization')).toBe('Bearer user-token');
    expect(headers?.get('client-id')).toBe('test-client-id');
    expect(headers?.get('x-api-key')).toBe('secret-api-key');
    expect(headers?.get('content-type')).toBeNull();
  });

  it('never shows secrets returned by the API', async () => {
    network.use(http.get('https://api.example.com/echo', () => HttpResponse.json({
      echo: 'your token is user-token and key secret-api-key',
      access_token: 'leaked',
      nested: { Authorization: 'Bearer leaked', visible: 'yes' },
    })));
    const observeResult = vi.fn();
    const definition = executor.parseChatCommandRequestDirective(
      'url=(https://api.example.com/echo GET headers={Authorization={TWITCH_USER_ACCESS_TOKEN}, X-Api-Key={API_KEY}} response="{ENDPOINT_RESPONSE.echo} [{ENDPOINT_RESPONSE.access_token}] {ENDPOINT_RESPONSE.nested.visible}")',
    );

    await expect(executor.executeChatCommandDefinition(definition, '', { observeResult, channel }))
      .resolves.toBe('your token is [redacted] and key [redacted] [] yes');
    expect(observeResult).toHaveBeenCalledWith({
      response: { echo: 'your token is [redacted] and key [redacted]', nested: { visible: 'yes' } },
    });
  });

  it('fails clearly when a user variable is not set', async () => {
    const definition = executor.parseChatCommandRequestDirective(
      'url=(https://api.example.com/me GET headers={X-Key={UNSET_KEY}} response="ok")',
    );
    await expect(executor.executeChatCommandDefinition(definition, '', { channel }))
      .rejects.toThrow('Variable {UNSET_KEY} is not set.');
  });
});

describe('request bodies', () => {
  it('sends JSON with arguments, literals, and defaults, omitting missing optional arguments', async () => {
    let body: unknown;
    let contentType: string | null = null;
    network.use(http.post('https://api.example.com/clips', async ({ request }) => {
      body = await request.json();
      contentType = request.headers.get('content-type');
      return HttpResponse.json({ id: 'clip-1' }, { status: 201 });
    }));
    const definition = executor.parseChatCommandRequestDirective(
      'url=(https://api.example.com/clips POST body={title, author={USER.username}, count=2, live=true, tags=[a, {title}], note, region} '
      + 'optional=note,region response="Clip {ENDPOINT_RESPONSE.id}: {title}")',
    );

    await expect(executor.executeChatCommandDefinition(definition, '  Mi clip  ', {
      runtimeContext: { USER: { username: 'ana' } },
      defaultBodyValues: { region: 'las' },
    })).resolves.toBe('Clip clip-1: Mi clip');
    expect(contentType).toBe('application/json');
    expect(body).toEqual({ title: 'Mi clip', author: 'ana', count: 2, live: true, tags: ['a', 'Mi clip'], region: 'las' });
  });

  it('prefers an explicit argument over a body default', async () => {
    let body: unknown;
    network.use(http.post('https://api.example.com/rank', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json({});
    }));
    const definition = executor.parseChatCommandRequestDirective(
      'url=(https://api.example.com/rank POST body={name, region} optional=region response="ok")',
    );
    await executor.executeChatCommandDefinition(definition, 'ana / region=na', { defaultBodyValues: { region: 'las' } });
    expect(body).toEqual({ name: 'ana', region: 'na' });
  });

  it('looks up defaults keyed by a resolved body value for the fields after it', async () => {
    let body: unknown;
    network.use(http.post('https://api.example.com/player', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json({});
    }));
    const definition = executor.parseChatCommandRequestDirective(
      'url=(https://api.example.com/player POST body={player, region, tag} optional=region,tag response="ok")',
    );
    const resolveDefaultBodyValues = vi.fn(async (value: string) => (
      value === 'runge' ? { region: 'las', tag: 'rk93' } : undefined
    ));

    await executor.executeChatCommandDefinition(definition, 'runge', { resolveDefaultBodyValues });
    expect(body).toEqual({ player: 'runge', region: 'las', tag: 'rk93' });
    expect(resolveDefaultBodyValues).toHaveBeenCalledWith('runge');
  });

  it('inserts the result of referenced commands', async () => {
    let body: unknown;
    network.use(http.post('https://api.example.com/msg', async ({ request }) => {
      body = await request.json();
      return HttpResponse.json({});
    }));
    const resolveCommandReference = vi.fn(async (alias: string, args: Record<string, unknown>) => `  ${alias}:${JSON.stringify(args)}  `);
    const definition = executor.parseChatCommandRequestDirective(
      'url=(https://api.example.com/msg POST body={a={command=(!other who={name})}, b={command=(!forward)}} response="ok")',
    );
    await executor.executeChatCommandDefinition(definition, 'zoe', { resolveCommandReference });
    expect(body).toEqual({ a: '!other:{"who":"zoe"}', b: '!forward:{"name":"zoe"}' });
    expect(resolveCommandReference).toHaveBeenNthCalledWith(1, '!other', { who: 'zoe' }, false);
    expect(resolveCommandReference).toHaveBeenNthCalledWith(2, '!forward', { name: 'zoe' }, true);
  });

  it('fails when a referenced command returns nothing or there is no resolver', async () => {
    const definition = executor.parseChatCommandRequestDirective(
      'url=(https://api.example.com/msg POST body={a={command=(!empty)}} response="ok")',
    );
    await expect(executor.executeChatCommandDefinition(definition, '', { resolveCommandReference: async () => '   ' }))
      .rejects.toThrow('Command "!empty" returned an empty value.');
    await expect(executor.executeChatCommandDefinition(definition, ''))
      .rejects.toThrow('Endpoint command references are not available in this context.');
  });
});

describe('argument checks', () => {
  const definition = () => executor.parseChatCommandRequestDirective(
    'url=(https://api.example.com/u/{user} GET response="{user} {extra}")',
  );

  it('requires the arguments the request uses', async () => {
    await expect(executor.executeChatCommandDefinition(definition(), '')).rejects.toThrow('Missing command argument "user".');
  });

  it('rejects arguments the command does not use', async () => {
    await expect(executor.executeChatCommandDefinition(definition(), { user: 'a', other: 'b' }))
      .rejects.toThrow('Command argument "other" is not used by the command.');
  });

  it('fills missing arguments with default argument values', async () => {
    network.use(http.get('https://api.example.com/u/:user', () => HttpResponse.json({})));
    await expect(executor.executeChatCommandDefinition(definition(), '', { defaultArgumentValues: { user: 'def' } }))
      .resolves.toBe('def');
  });

  it('does not allow optional arguments in the URL to be left out', async () => {
    const optionalInUrl = executor.parseChatCommandRequestDirective(
      'url=(https://api.example.com/u/{user} GET optional=user response="x")',
    );
    await expect(executor.executeChatCommandDefinition(optionalInUrl, ''))
      .rejects.toThrow('Optional command argument "user" cannot be used in the request URL.');
  });

  it('renders commands without a request directly', async () => {
    await expect(executor.executeChatCommandDefinition({ response: 'Hola {name}!' }, 'Ana')).resolves.toBe('Hola Ana!');
  });
});

describe('failed requests', () => {
  const failing = () => executor.parseChatCommandRequestDirective(
    'url=(https://api.example.com/fail GET response="ok" error="Error {ENDPOINT_ERROR.status}: {ENDPOINT_ERROR.data.message}")',
  );

  it('renders the error template for non-2xx responses', async () => {
    network.use(http.get('https://api.example.com/fail', () => HttpResponse.json({ message: 'not found' }, { status: 404 })));
    const observeResult = vi.fn();
    await expect(executor.executeChatCommandDefinition(failing(), '', { observeResult })).resolves.toBe('Error 404: not found');
    expect(observeResult).toHaveBeenCalledWith({ error: { status: 404, data: { message: 'not found' } } });
  });

  it('does not follow redirects', async () => {
    network.use(http.get('https://api.example.com/fail', () => new HttpResponse(null, {
      status: 302,
      headers: { Location: 'https://internal.example.com/' },
    })));
    await expect(executor.executeChatCommandDefinition(failing(), '')).resolves.toBe('Error 302:');
  });

  it('renders the error template when the network fails', async () => {
    network.use(http.get('https://api.example.com/fail', () => HttpResponse.error()));
    const observeResult = vi.fn();
    await expect(executor.executeChatCommandDefinition(failing(), '', { observeResult })).resolves.toBe('Error :');
    expect(observeResult).toHaveBeenCalledWith({ error: { status: undefined, data: undefined } });
  });

  it('rejects responses larger than 64 KB', async () => {
    network.use(http.get('https://api.example.com/fail', () => HttpResponse.text('x'.repeat(70 * 1024))));
    await expect(executor.executeChatCommandDefinition(failing(), '')).resolves.toBe('Error :');
  });

  it('uses the default error message', async () => {
    network.use(http.get('https://api.example.com/x', () => HttpResponse.json({}, { status: 500 })));
    const definition = executor.parseChatCommandRequestDirective('url=(https://api.example.com/x GET response="ok")');
    await expect(executor.executeChatCommandDefinition(definition, '')).resolves.toBe('The request failed.');
  });
});

describe('getChatCommandEndpointTelemetryData', () => {
  it('returns small responses whole, without secret fields or bearer tokens', async () => {
    await expect(executor.getChatCommandEndpointTelemetryData('{ENDPOINT_RESPONSE.a}', {
      a: 'Bearer abc.def',
      api_key: 'x',
      clientSecret: 'y',
      list: [{ token: 'z', ok: 1 }],
    })).resolves.toEqual({ a: 'Bearer [redacted]', list: [{ ok: 1 }] });
  });

  it('keeps only the fields the template uses when the response is larger than 8 KB', async () => {
    const data = { name: 'kept', items: [{ id: 1 }, { id: 2 }], noise: 'x'.repeat(10_000) };
    await expect(executor.getChatCommandEndpointTelemetryData('{ENDPOINT_RESPONSE.name} {ENDPOINT_RESPONSE.items.1.id}', data))
      .resolves.toEqual({ name: 'kept', items: [undefined, { id: 2 }] });
  });

  it('falls back to the rendered text when even the used fields are too large', async () => {
    const data = { huge: 'y'.repeat(10_000) };
    const result = await executor.getChatCommandEndpointTelemetryData('size {ENDPOINT_ERROR.huge}', data, 'ENDPOINT_ERROR');
    expect(result).toEqual({ displayed: `size ${'y'.repeat(392)}...` });
  });
});
