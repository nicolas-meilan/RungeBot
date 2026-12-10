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

  it('collapses the menu to its icons, remembers it, and starts collapsed in the overlay editor', async () => {
    mockSession();
    mockStatus();
    const overlayApi = '/api/channels/00000000-0000-4000-8000-000000000001/overlay';
    network.use(
      http.get(overlayApi, () => HttpResponse.json({ url: 'http://localhost:3000/overlay/token' })),
      http.get(`${overlayApi}/settings`, () => HttpResponse.json({ width: 1920, height: 1080 })),
      http.get(`${overlayApi}/catalog`, () => HttpResponse.json([])),
      http.get(`${overlayApi}/assets`, () => HttpResponse.json([])),
    );
    renderApp('/channels/00000000-0000-4000-8000-000000000001');
    await screen.findByRole('heading', { level: 1, name: 'streamer' });
    const menu = screen.getByRole('navigation', { name: 'Panel' });
    expect(within(menu).getByRole('button', { name: 'Collapse the menu' }).getAttribute('aria-expanded')).toBe('true');

    // The overlay editor collapses it without changing the stored choice, and it can open there.
    await userEvent.click(within(menu).getByRole('link', { name: 'Overlay' }));
    expect(await within(menu).findByRole('button', { name: 'Expand the menu' })).toBeTruthy();
    expect(within(menu).getByRole('link', { name: 'Overlay' }).getAttribute('title')).toBe('Overlay');
    await userEvent.click(within(menu).getByRole('button', { name: 'Expand the menu' }));
    expect(within(menu).getByRole('button', { name: 'Collapse the menu' })).toBeTruthy();
    expect(localStorage.getItem('runge-bot-menu-collapsed')).toBeNull();

    await userEvent.click(within(menu).getByRole('link', { name: 'Home' }));
    await userEvent.click(await within(menu).findByRole('button', { name: 'Collapse the menu' }));
    expect(localStorage.getItem('runge-bot-menu-collapsed')).toBe('true');
    const home = within(menu).getByRole('link', { name: 'Home' });
    expect(home.getAttribute('title')).toBe('Home');
    expect(within(home).getByText('Home').className).toContain('lg:sr-only');
  });
});
