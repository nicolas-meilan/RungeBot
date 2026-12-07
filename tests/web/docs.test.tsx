import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type { Event } from '@runge-bot/contracts/channels';
import { chooseOption, mockPanelEvents, mockSession, network, renderApp } from './helpers';

const FOLLOW: Event = { sourceType: 'eventsub', eventKey: 'onfollow', action: 'Gracias ', description: '' };

describe('documentation', () => {
  it('opens without a session, with a way to log in', async () => {
    mockSession(null);
    const { history } = renderApp('/docs');
    expect(await screen.findByRole('heading', { level: 1, name: 'Getting started' })).toBeTruthy();
    expect(history.location.pathname).toBe('/docs/start');
    expect(screen.getByRole('link', { name: 'Log in' }).getAttribute('href')).toContain('/auth/twitch/panel');
  });

  it('moves between pages and recipes from its index', async () => {
    mockSession(null);
    const { history } = renderApp('/docs/start');
    const menu = (await screen.findAllByRole('navigation', { name: 'Documentation' }))[0];
    await userEvent.click(within(menu).getByRole('link', { name: 'Lists' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Lists' })).toBeTruthy();
    expect(history.location.pathname).toBe('/docs/lists');

    await userEvent.click(within(menu).getByRole('link', { name: 'A greeting with two names' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'A greeting with two names' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'What to create' })).toBeTruthy();
  });

  it('says so for a page that does not exist', async () => {
    mockSession(null);
    renderApp('/docs/nothing');
    expect(await screen.findByText('That page of the documentation does not exist.')).toBeTruthy();
  });

  it('follows the language picked in its header', async () => {
    mockSession(null);
    renderApp('/docs/lists');
    await screen.findByRole('heading', { level: 1, name: 'Lists' });
    await chooseOption('Language', 'Español');
    expect(await screen.findByRole('heading', { level: 1, name: 'Listas' })).toBeTruthy();
  });

  it('offers the panel to a session', async () => {
    mockSession();
    renderApp('/docs/start');
    expect(await screen.findByRole('link', { name: 'Open the panel' })).toBeTruthy();
  });

  it('keeps the panel behind the login, which links to the documentation', async () => {
    mockSession(null);
    const { history } = renderApp('/channels/1/events');
    await userEvent.click(await screen.findByRole('link', { name: 'Documentation' }));
    await waitFor(() => expect(history.location.pathname).toBe('/docs/start'));
  });
});

describe('template help in the editors', () => {
  const openEventEditor = async () => {
    mockSession();
    mockPanelEvents();
    network.use(http.get('/api/channels/1/events', () => HttpResponse.json([FOLLOW])));
    renderApp('/channels/1/events/eventsub/onfollow');
    const action = await screen.findByLabelText('Action') as HTMLTextAreaElement;
    await waitFor(() => expect(action.value).toBe('Gracias '));
    return action;
  };

  it('lists only what an event action can use, and searches it', async () => {
    await openEventEditor();
    expect(screen.getByRole('link', { name: /Guide/ }).getAttribute('href')).toBe('/docs/events');
    await userEvent.click(screen.getByRole('button', { name: 'Variables and functions' }));
    const panel = await screen.findByRole('dialog', { name: 'Variables and functions' });
    expect(within(panel).getByText('{DATA.}')).toBeTruthy();
    expect(within(panel).getByText('{EVENT_NAME}')).toBeTruthy();
    expect(within(panel).queryByText('{TIMER_NAME}')).toBeNull();
    expect(within(panel).queryByText('{ENDPOINT_RESPONSE.}')).toBeNull();

    await userEvent.type(within(panel).getByRole('searchbox', { name: 'Search' }), 'zzzz');
    expect(within(panel).getByText('Nothing matches.')).toBeTruthy();
  });

  it('inserts a variable where the cursor was', async () => {
    const action = await openEventEditor();
    action.focus();
    action.setSelectionRange(0, 0);
    await userEvent.click(screen.getByRole('button', { name: 'Variables and functions' }));
    const panel = await screen.findByRole('dialog', { name: 'Variables and functions' });
    await userEvent.type(within(panel).getByRole('searchbox', { name: 'Search' }), 'EVENT_NAME');
    await userEvent.click(within(panel).getByRole('button', { name: 'Insert EVENT_NAME' }));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(action.value).toBe('{EVENT_NAME}Gracias ');
  });

  it('inserts a function with the cursor inside its parentheses', async () => {
    const action = await openEventEditor();
    action.focus();
    action.setSelectionRange(action.value.length, action.value.length);
    await userEvent.click(screen.getByRole('button', { name: 'Variables and functions' }));
    const panel = await screen.findByRole('dialog', { name: 'Variables and functions' });
    await userEvent.click(within(panel).getByRole('button', { name: 'Functions' }));
    await userEvent.click(within(panel).getByRole('button', { name: 'Insert username' }));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(action.value).toBe('Gracias {username=()}');
    expect(action.selectionStart).toBe('Gracias {username=('.length);
  });
});
