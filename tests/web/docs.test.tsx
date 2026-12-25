import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type { Event, List } from '@runge-bot/contracts/channels';
import { chooseOption, mockPanelEvents, mockSession, mockStatus, network, renderApp, templateEditor, templateValue } from './helpers';

const FOLLOW: Event = { sourceType: 'eventsub', eventKey: 'onfollow', action: 'Gracias ', description: '' };

/** The channel's lists, which the variables and functions panel reads when it opens. */
const mockLists = (lists: List[] = []) => network.use(
  http.get('/api/channels/00000000-0000-4000-8000-000000000001/lists', () => HttpResponse.json(lists)),
);

describe('documentation', () => {
  it('opens without a session, with a way to log in', async () => {
    mockSession(null);
    const { history } = renderApp('/docs');
    expect(await screen.findByRole('heading', { level: 1, name: 'Getting started with your Twitch bot' })).toBeTruthy();
    expect(history.location.pathname).toBe('/docs/start');
    expect(screen.getByRole('link', { name: 'Log in' }).getAttribute('href')).toBe('/');
    await userEvent.click(screen.getByRole('link', { name: 'Log in' }));
    expect(await screen.findByRole('link', { name: 'Log in with Twitch' })).toBeTruthy();
    expect(history.location.pathname).toBe('/');
  });

  it('moves between pages and recipes from its index', async () => {
    mockSession(null);
    const { history } = renderApp('/docs/start');
    const menu = (await screen.findAllByRole('navigation', { name: 'Documentation' }))[0];
    await userEvent.click(within(menu).getByRole('link', { name: 'Lists' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'How to make queues, counters, and rankings on Twitch' })).toBeTruthy();
    expect(history.location.pathname).toBe('/docs/lists');

    expect(within(menu).queryByRole('link', { name: 'A greeting with two names' })).toBeNull();

    await userEvent.click(within(menu).getByRole('link', { name: 'Recipes' }));
    expect(await screen.findByRole('heading', { level: 2, name: /With lists/ })).toBeTruthy();
    expect(within(menu).getByRole('link', { name: 'With lists' }).getAttribute('href')).toBe('/docs/recipes#lists');
    await userEvent.click(within(menu).getByRole('link', { name: 'A greeting with two names' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'A greeting with two names' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'What to create' })).toBeTruthy();
  });

  it('lists the sections and parts of the open page in its index', async () => {
    mockSession(null);
    renderApp('/docs/functions');
    await screen.findByRole('heading', { level: 1, name: 'Functions for Twitch commands' });
    const menu = screen.getAllByRole('navigation', { name: 'Documentation' })[0];
    expect(within(menu).getByRole('link', { name: 'Choosing and calculating' }).getAttribute('href')).toBe('/docs/functions#choose');
    expect(within(menu).getByRole('link', { name: 'if: pick a text' }).getAttribute('href')).toBe('/docs/functions#if');
    expect(within(menu).queryByRole('link', { name: 'Reading a list' })).toBeNull();
    expect(screen.getByRole('heading', { level: 3, name: /if: pick a text/ })).toBeTruthy();
  });

  it('explains how to connect the channel and the bot', async () => {
    mockSession(null);
    renderApp('/docs/channel');
    expect(await screen.findByRole('heading', { level: 1, name: 'How to connect your Twitch channel and the bot' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 3, name: /With a separate account/ })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2, name: /Moderators/ })).toBeTruthy();
  });

  it('says so for a page that does not exist', async () => {
    mockSession(null);
    renderApp('/docs/nothing');
    expect(await screen.findByText('That page of the documentation does not exist.')).toBeTruthy();
  });

  it('follows the language picked in its header', async () => {
    mockSession(null);
    renderApp('/docs/lists');
    await screen.findByRole('heading', { level: 1, name: 'How to make queues, counters, and rankings on Twitch' });
    await chooseOption('Language', 'Español');
    expect(await screen.findByRole('heading', { level: 1, name: 'Cómo hacer colas, contadores y rankings en Twitch' })).toBeTruthy();
  });

  it('offers the panel to a session', async () => {
    mockSession();
    renderApp('/docs/start');
    expect(await screen.findByRole('link', { name: 'Open the panel' })).toBeTruthy();
  });

  it('keeps the panel behind the login, which links to the documentation', async () => {
    mockSession(null);
    const { history } = renderApp('/channels/00000000-0000-4000-8000-000000000001/events');
    await userEvent.click(await screen.findByRole('link', { name: 'Documentation' }));
    await waitFor(() => expect(history.location.pathname).toBe('/docs/start'));
  });
});

describe('documentation in the panel', () => {
  it('links to the documentation from every section', async () => {
    mockSession();
    mockStatus();
    mockPanelEvents();
    renderApp('/channels/00000000-0000-4000-8000-000000000001');
    await screen.findByRole('heading', { level: 1, name: 'streamer' });
    const menu = screen.getByRole('navigation', { name: 'Panel' });
    expect(within(menu).getByRole('link', { name: 'Documentation' }).getAttribute('href')).toBe('/docs');
    expect(screen.getByRole('link', { name: /Guide/ }).getAttribute('href')).toBe('/docs/channel');
  });

  it('shows a new command how to write it, and opens its variables and functions', async () => {
    mockSession();
    mockPanelEvents();
    mockLists();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/commands/new');
    const help = await screen.findByRole('complementary', { name: 'Help' });
    expect(within(help).getByRole('heading', { name: 'How do I write the response?' })).toBeTruthy();
    expect(within(help).getByRole('link', { name: /Read the guide/ }).getAttribute('href')).toBe('/docs/commands#create');
    await userEvent.click(within(help).getByRole('button', { name: 'See variables and functions' }));
    const panel = await screen.findByRole('dialog', { name: 'Variables and functions' });
    await userEvent.type(within(panel).getByRole('searchbox', { name: 'Search' }), 'displayName');
    await userEvent.click(within(panel).getByRole('button', { name: 'Insert USER.displayName' }));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await templateValue('Response')).toBe('{USER.displayName}');
  });
});

describe('template help in the editors', () => {
  const openEventEditor = async () => {
    mockSession();
    mockPanelEvents();
    network.use(http.get('/api/channels/00000000-0000-4000-8000-000000000001/events', () => HttpResponse.json([FOLLOW])));
    mockLists();
    renderApp('/channels/00000000-0000-4000-8000-000000000001/events/eventsub/onfollow');
    const action = await templateEditor('Action');
    expect(action.state.doc.toString()).toBe('Gracias ');
    return action;
  };

  it('lists only what an event action can use, and searches it', async () => {
    await openEventEditor();
    const help = screen.getByRole('complementary', { name: 'Help' });
    expect(within(help).queryByRole('heading')).toBeNull();
    expect(within(help).getByRole('button', { name: 'See variables and functions' })).toBeTruthy();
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

  it('offers the channel\'s own lists with the fields their items have', async () => {
    const action = await openEventEditor();
    mockLists([{ name: 'torneo', isAvailable: true, expiration: null, items: [{ key: 'ana', value: 'Ana', puntos: 3, timestamp: 1 }] }]);
    act(() => action.dispatch({ selection: { anchor: 0 } }));
    await userEvent.click(screen.getByRole('button', { name: 'Variables and functions' }));
    const panel = await screen.findByRole('dialog', { name: 'Variables and functions' });
    expect(await within(panel).findByText('{LIST.torneo.value}')).toBeTruthy();
    expect(within(panel).getByText('{LIST.torneo.key}')).toBeTruthy();
    expect(within(panel).getByText('{LIST.torneo.ison}')).toBeTruthy();
    expect(within(panel).getByText('{LIST.torneo.puntos}')).toBeTruthy();
    expect(within(panel).queryByText('{LIST.torneo.timestamp}')).toBeNull();
    await userEvent.type(within(panel).getByRole('searchbox', { name: 'Search' }), 'torneo');
    await userEvent.click(within(panel).getByRole('button', { name: 'Insert LIST.torneo.find().value' }));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(action.state.doc.toString()).toBe('{LIST.torneo.find().value}Gracias ');
    expect(action.state.selection.main.head).toBe('{LIST.torneo.find('.length);
  });

  it('inserts a variable where the cursor was', async () => {
    const action = await openEventEditor();
    act(() => action.dispatch({ selection: { anchor: 0 } }));
    await userEvent.click(screen.getByRole('button', { name: 'Variables and functions' }));
    const panel = await screen.findByRole('dialog', { name: 'Variables and functions' });
    await userEvent.type(within(panel).getByRole('searchbox', { name: 'Search' }), 'EVENT_NAME');
    await userEvent.click(within(panel).getByRole('button', { name: 'Insert EVENT_NAME' }));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(action.state.doc.toString()).toBe('{EVENT_NAME}Gracias ');
  });

  it('inserts a function with the cursor inside its parentheses', async () => {
    const action = await openEventEditor();
    act(() => action.dispatch({ selection: { anchor: action.state.doc.length } }));
    await userEvent.click(screen.getByRole('button', { name: 'Variables and functions' }));
    const panel = await screen.findByRole('dialog', { name: 'Variables and functions' });
    await userEvent.click(within(panel).getByRole('button', { name: 'Functions' }));
    await userEvent.click(within(panel).getByRole('button', { name: 'Insert username' }));
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(action.state.doc.toString()).toBe('Gracias {username=()}');
    expect(action.state.selection.main.head).toBe('Gracias {username=('.length);
  });
});
