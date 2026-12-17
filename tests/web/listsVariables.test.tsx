import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type { List } from '@runge-bot/contracts/channels';
import { findToast, mockExportDownload, mockSession, network, renderApp, writeTemplate } from './helpers';

type Received = Array<{ method: string; path: string; body?: unknown }>;

const COLA: List = {
  name: 'cola',
  isAvailable: true,
  expiration: { minutes: 120, action: null },
  items: [
    { key: 'pepe', value: 'Pepe', rango: 'oro', timestamp: 1_700_000_000_000 },
    { key: 'juan', value: 'Juan', timestamp: 1_700_000_100_000 },
  ],
};
const SORTEO: List = { name: 'sorteo', isAvailable: false, expiration: null, items: [] };

/** The lists API of channel 1 over in-memory lists. */
const mockLists = (initial: List[] = [COLA, SORTEO]) => {
  let lists: List[] = structuredClone(initial);
  const received: Received = [];
  const record = async (method: string, request: Request, path: string) => {
    const text = await request.text();
    received.push({ method, path: decodeURIComponent(path), ...(text ? { body: JSON.parse(text) } : {}) });
  };
  const find = (name: unknown) => lists.find((list) => list.name === name)!;
  network.use(
    http.get('/api/channels/00000000-0000-4000-8000-000000000001/lists', () => HttpResponse.json(lists)),
    http.put('/api/channels/00000000-0000-4000-8000-000000000001/lists/:name/availability', async ({ params, request }) => {
      await record('PUT', request, `/lists/${String(params.name)}/availability`);
      const list = find(params.name);
      list.isAvailable = !list.isAvailable;
      return new HttpResponse(null, { status: 204 });
    }),
    http.put('/api/channels/00000000-0000-4000-8000-000000000001/lists/:name', async ({ params, request }) => {
      await record('PUT', request, `/lists/${String(params.name)}`);
      const { expiration } = received.at(-1)!.body as { expiration?: List['expiration'] };
      const existing = lists.find((list) => list.name === params.name);
      if (existing) existing.expiration = expiration ? { minutes: expiration.minutes, action: expiration.action || null } : null;
      else lists = [...lists, { name: String(params.name).trim().replace(/\s+/g, '_'), isAvailable: true, expiration: null, items: [] }];
      return HttpResponse.json({ changed: true });
    }),
    http.delete('/api/channels/00000000-0000-4000-8000-000000000001/lists/:name', async ({ params, request }) => {
      await record('DELETE', request, `/lists/${String(params.name)}`);
      lists = lists.filter((list) => list.name !== params.name);
      return new HttpResponse(null, { status: 204 });
    }),
    http.post('/api/channels/00000000-0000-4000-8000-000000000001/lists/:name/clean', async ({ params, request }) => {
      await record('POST', request, `/lists/${String(params.name)}/clean`);
      find(params.name).items = [];
      return HttpResponse.json({ removed: 2 });
    }),
    http.post('/api/channels/00000000-0000-4000-8000-000000000001/lists/:name/items', async ({ params, request }) => {
      await record('POST', request, `/lists/${String(params.name)}/items`);
      const { item } = received.at(-1)!.body as { item: List['items'][number] };
      const list = find(params.name);
      if (list.items.some(({ key }) => key === item.key)) return HttpResponse.json({ message: 'The item is already in the list.' }, { status: 409 });
      list.items.push({ ...item, timestamp: 1_700_000_200_000 });
      return HttpResponse.json({ position: list.items.length }, { status: 201 });
    }),
    http.patch('/api/channels/00000000-0000-4000-8000-000000000001/lists/:name/items/:key', async ({ params, request }) => {
      await record('PATCH', request, `/lists/${String(params.name)}/items/${String(params.key)}`);
      const { changes } = received.at(-1)!.body as { changes: Record<string, unknown> };
      const item = find(params.name).items.find(({ key }) => key === params.key)!;
      Object.assign(item, changes);
      return new HttpResponse(null, { status: 204 });
    }),
    http.delete('/api/channels/00000000-0000-4000-8000-000000000001/lists/:name/items/:key', async ({ params, request }) => {
      await record('DELETE', request, `/lists/${String(params.name)}/items/${String(params.key)}`);
      const list = find(params.name);
      list.items = list.items.filter(({ key }) => key !== params.key);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return received;
};

const tableRows = (scope: HTMLElement = document.body) => within(within(scope).getByRole('table')).getAllByRole('row')
  .map((row) => [...(row as HTMLTableRowElement).cells].map((cell) => cell.textContent));

describe('lists', () => {
  it('shows the open or closed pill next to the name on the list detail page', async () => {
    mockSession();
    const received = mockLists();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/lists/cola');

    await screen.findByRole('button', { name: 'cola open' });
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading.textContent).toContain('cola');
    expect(heading.textContent).toContain('Open');
    const status = within(heading).getByRole('button', { name: 'cola open' });
    expect(status).toBeTruthy();
    await userEvent.click(status);
    expect(await within(heading).findByText('Closed')).toBeTruthy();
    expect(await findToast('List cola closed')).toBeTruthy();
    expect(received).toEqual([{ method: 'PUT', path: '/lists/cola/availability', body: { available: false } }]);
  });

  it('shows each list with its items, status, and expiration, and opens or closes it', async () => {
    mockSession();
    const received = mockLists();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/lists');
    await screen.findByRole('link', { name: 'cola' });
    expect(tableRows().slice(1).map((row) => row.slice(0, 4))).toEqual([
      ['cola', '2', 'Open', 'After 2 hours'],
      ['sorteo', '0', 'Closed', 'Never'],
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'sorteo open' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'sorteo open' }).getAttribute('aria-pressed')).toBe('true'));
    expect(received).toEqual([{ method: 'PUT', path: '/lists/sorteo/availability', body: { available: true } }]);
  });

  it('downloads the export archive of a list', async () => {
    mockSession();
    mockLists();
    const { saved } = mockExportDownload('lists/cola');
    renderApp('/channels/00000000-0000-4000-8000-000000000001/lists');
    await userEvent.click(await screen.findByRole('button', { name: 'Export cola' }));
    await waitFor(() => expect(saved.map(({ name }) => name)).toEqual(['runge-bot-cola.zip']));
  });

  it('creates a list, filters to it, and opens it from the toast', async () => {
    mockSession();
    const received = mockLists([COLA]);
    const { history } = renderApp('/channels/00000000-0000-4000-8000-000000000001/lists');
    await screen.findByRole('link', { name: 'cola' });
    await userEvent.type(screen.getByLabelText('New list'), 'mi cola');
    await userEvent.click(screen.getByRole('button', { name: 'Create list' }));
    await waitFor(() => expect(history.location.pathname).toBe('/channels/00000000-0000-4000-8000-000000000001/lists'));
    expect(received).toEqual([{ method: 'PUT', path: '/lists/mi cola', body: {} }]);
    expect((screen.getByLabelText('Search') as HTMLInputElement).value).toBe('mi_cola');
    await waitFor(() => expect(tableRows().slice(1).map((row) => row[0])).toEqual(['mi_cola']));

    await userEvent.clear(screen.getByLabelText('Search'));
    await waitFor(() => expect(tableRows().slice(1).map((row) => row[0])).toEqual(['cola', 'mi_cola']));

    const toastRegion = screen.getByRole('region', { name: 'Notifications' });
    await userEvent.click(within(toastRegion).getByRole('link', { name: /List mi_cola added/ }));
    await waitFor(() => expect(history.location.pathname).toBe('/channels/00000000-0000-4000-8000-000000000001/lists/mi_cola'));
    expect(await screen.findByRole('heading', { level: 1, name: /mi_cola/ })).toBeTruthy();
  });

  it('shows an error toast when creating a list fails', async () => {
    mockSession();
    mockLists([]);
    network.use(
      http.put('/api/channels/00000000-0000-4000-8000-000000000001/lists/:name', () => HttpResponse.json({ message: 'Invalid list name.' }, { status: 400 })),
    );
    renderApp('/channels/00000000-0000-4000-8000-000000000001/lists');
    expect(await screen.findByText('No lists yet.')).toBeTruthy();
    await userEvent.type(screen.getByLabelText('New list'), 'mala');
    await userEvent.click(screen.getByRole('button', { name: 'Create list' }));
    const toastRegion = screen.getByRole('region', { name: 'Notifications' });
    expect(within(toastRegion).getByText('Could not create list: Invalid list name.')).toBeTruthy();
    expect(within(toastRegion).queryByText('Invalid list name.')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('adds, edits, and removes items', async () => {
    mockSession();
    const received = mockLists();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/lists/cola');
    const items = await screen.findByRole('region', { name: 'Items (2)' });
    expect(tableRows(items).map((row) => row.slice(0, 3))).toEqual([
      ['Key', 'Value', 'rango'], ['pepe', 'Pepe', 'oro'], ['juan', 'Juan', ''],
    ]);

    const add = within(items).getByRole('form', { name: 'Add an item' });
    await userEvent.type(within(add).getByLabelText('Key'), 'pepe');
    await userEvent.type(within(add).getByLabelText('Value'), 'Otro');
    await userEvent.click(within(add).getByRole('button', { name: 'Add item' }));
    expect(await findToast('That item is already in the list.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    await userEvent.clear(within(add).getByLabelText('Key'));
    await userEvent.type(within(add).getByLabelText('Key'), 'ana');
    await userEvent.type(within(add).getByLabelText('More fields (JSON, optional)'), '{{"rango": "plata"}');
    await userEvent.click(within(add).getByRole('button', { name: 'Add item' }));
    expect(await screen.findByRole('region', { name: 'Items (3)' })).toBeTruthy();
    expect(await findToast('Item ana added')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Edit juan' }));
    const edit = screen.getByRole('form', { name: 'Edit item juan' });
    expect((within(edit).getByLabelText('Fields (JSON)') as HTMLTextAreaElement).value).toBe('{\n  "value": "Juan"\n}');
    await userEvent.clear(within(edit).getByLabelText('Fields (JSON)'));
    await userEvent.type(within(edit).getByLabelText('Fields (JSON)'), '{{"rango": "bronce"}');
    await userEvent.click(within(edit).getByRole('button', { name: 'Save item' }));
    await waitFor(() => expect(screen.queryByRole('form', { name: 'Edit item juan' })).toBeNull());
    expect(await findToast('Item juan saved')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Remove pepe' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(tableRows().slice(1).map((row) => row.slice(0, 3))).toEqual([['juan', 'Juan', 'bronce'], ['ana', 'Otro', 'plata']]));
    expect(received).toEqual([
      { method: 'POST', path: '/lists/cola/items', body: { item: { key: 'pepe', value: 'Otro' } } },
      { method: 'POST', path: '/lists/cola/items', body: { item: { rango: 'plata', key: 'ana', value: 'Otro' } } },
      { method: 'PATCH', path: '/lists/cola/items/juan', body: { changes: { rango: 'bronce' } } },
      { method: 'DELETE', path: '/lists/cola/items/pepe' },
    ]);
    expect(await findToast('Item pepe removed')).toBeTruthy();
  });

  it('empties the list, changes its expiration, and deletes it', async () => {
    mockSession();
    const received = mockLists();
    const { history } = renderApp('/channels/00000000-0000-4000-8000-000000000001/lists/cola');
    await userEvent.click(await screen.findByRole('button', { name: 'Remove every item of cola' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByText('The list is empty.')).toBeTruthy();
    expect(await findToast('List cola emptied')).toBeTruthy();

    const minutes = screen.getByLabelText('Items expire after (minutes)');
    expect((minutes as HTMLInputElement).value).toBe('120');
    await userEvent.clear(minutes);
    await userEvent.type(minutes, '30');
    await writeTemplate('Action when an item expires', 'Chau {ITEM.key}');
    await userEvent.click(screen.getByRole('button', { name: 'Save expiration' }));
    expect(await screen.findByRole('heading', { name: 'Expiration: After 30 minutes' })).toBeTruthy();
    expect(await findToast('Expiration saved')).toBeTruthy();
    await userEvent.clear(minutes);
    await userEvent.click(screen.getByRole('button', { name: 'Save expiration' }));
    expect(await screen.findByRole('heading', { name: 'Expiration: Never' })).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Delete cola' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(history.location.pathname).toBe('/channels/00000000-0000-4000-8000-000000000001/lists'));
    expect(received).toEqual([
      { method: 'POST', path: '/lists/cola/clean' },
      { method: 'PUT', path: '/lists/cola', body: { expiration: { minutes: 30, action: 'Chau {ITEM.key}' } } },
      { method: 'PUT', path: '/lists/cola', body: { expiration: null } },
      { method: 'DELETE', path: '/lists/cola' },
    ]);
    expect(await findToast('List cola deleted')).toBeTruthy();
  });

  it('says when a list does not exist', async () => {
    mockSession();
    mockLists([]);
    renderApp('/channels/00000000-0000-4000-8000-000000000001/lists/nada');
    expect((await screen.findByRole('alert')).textContent).toBe('List nada not found.');
  });
});

describe('variables', () => {
  it('lists the names, sets a value without showing it, and deletes a variable', async () => {
    mockSession();
    let names = ['API_KEY'];
    const received: Received = [];
    network.use(
      http.get('/api/channels/00000000-0000-4000-8000-000000000001/variables', () => HttpResponse.json({ names })),
      http.put('/api/channels/00000000-0000-4000-8000-000000000001/variables/:name', async ({ params, request }) => {
        received.push({ method: 'PUT', path: `/variables/${String(params.name)}`, body: await request.json() });
        names = [...names, String(params.name).toUpperCase().replace(/\s+/g, '_')];
        return HttpResponse.json({ name: names.at(-1) });
      }),
      http.delete('/api/channels/00000000-0000-4000-8000-000000000001/variables/:name', ({ params }) => {
        received.push({ method: 'DELETE', path: `/variables/${String(params.name)}` });
        names = names.filter((name) => name !== params.name);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderApp('/channels/00000000-0000-4000-8000-000000000001/variables');
    expect(await screen.findByText('{API_KEY}')).toBeTruthy();

    const value = screen.getByLabelText('Value');
    expect(value.getAttribute('type')).toBe('password');
    await userEvent.type(screen.getByLabelText('Name'), 'valorant key');
    await userEvent.type(value, 'secreto');
    await userEvent.click(screen.getByRole('button', { name: 'Save variable' }));
    expect(await screen.findByText('Saved VALORANT_KEY.')).toBeTruthy();
    expect(await screen.findByText('{VALORANT_KEY}')).toBeTruthy();
    expect((value as HTMLInputElement).value).toBe('');
    expect(screen.queryByText('secreto')).toBeNull();

    await userEvent.click(screen.getByRole('button', { name: 'Delete API_KEY' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => expect(screen.queryByText('{API_KEY}')).toBeNull());
    expect(received).toEqual([
      { method: 'PUT', path: '/variables/valorant key', body: { value: 'secreto' } },
      { method: 'DELETE', path: '/variables/API_KEY' },
    ]);
  });

  it('is only for the broadcaster', async () => {
    mockSession();
    renderApp('/channels/00000000-0000-4000-8000-000000000007/variables');
    expect(await screen.findByRole('heading', { name: 'Only the broadcaster' })).toBeTruthy();
  });
});
