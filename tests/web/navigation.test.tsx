import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { mockSession, mockStatus, network, renderApp } from './helpers';

// The code of the commands page arrives when the test lets it: a slow network.
const chunk = vi.hoisted(() => {
  let arrive!: () => void;
  const arrived = new Promise<void>((resolve) => { arrive = resolve; });
  return { arrive, arrived };
});
vi.mock('../../apps/web/src/content/commands/CommandsPage', async (importOriginal) => {
  await chunk.arrived;
  return importOriginal();
});

describe('navigation', () => {
  it('keeps the menu while the code of the next page loads, with a skeleton in its place', async () => {
    mockSession();
    mockStatus();
    network.use(http.get('/api/channels/00000000-0000-4000-8000-000000000001/commands', () => HttpResponse.json([])));
    renderApp('/channels/00000000-0000-4000-8000-000000000001');
    await screen.findByRole('heading', { level: 1, name: 'streamer' });
    const menu = screen.getByRole('navigation', { name: 'Panel' });

    await userEvent.click(within(menu).getByRole('link', { name: 'Commands' }));
    // The router shows the pending page after its pendingMs (1 s).
    expect((await within(screen.getByRole('main')).findByRole('status', {}, { timeout: 3000 })).textContent).toBe('Loading…');
    expect(screen.getByRole('navigation', { name: 'Panel' })).toBe(menu);

    chunk.arrive();
    expect(await screen.findByRole('heading', { level: 1, name: 'Commands' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Panel' })).toBe(menu);
  });
});
