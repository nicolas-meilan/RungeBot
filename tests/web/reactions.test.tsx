import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import type { Reaction, SaveReaction } from '@runge-bot/contracts/channels';
import { chooseOption, findToast, mockExportDownload, mockPanelEvents, mockSession, network, renderApp, SESSION, templateValue, writeTemplate } from './helpers';

const CHANNEL_ID = SESSION.channels[0]!.id;
const PAGE = `/channels/${CHANNEL_ID}/reactions`;
const HELLO: Reaction = { id: 1, phrases: ['hola', 'buenas noches'], action: '¡Hola, {USER.displayName}!', description: 'Saludo', cooldownSeconds: 30 };
const BYE: Reaction = { id: 2, phrases: ['chau'], action: 'Nos vemos', description: '', cooldownSeconds: 60 };

const mockReactions = (initial: Reaction[]) => {
  let reactions = [...initial];
  const received: Array<{ method: string; path: string; body?: unknown }> = [];
  const save = (id: number, body: SaveReaction) => {
    const taken = reactions.some((each) => each.id !== id && each.phrases.some((phrase) => body.phrases.includes(phrase)));
    if (taken) return HttpResponse.json({ message: `The phrase "${body.phrases[0]}" already belongs to another reaction.` }, { status: 400 });
    const reaction: Reaction = { id, description: '', cooldownSeconds: 30, ...body };
    reactions = [...reactions.filter((each) => each.id !== id), reaction];
    return HttpResponse.json(reaction);
  };
  network.use(
    http.get(`/api${PAGE}`, () => HttpResponse.json(reactions)),
    http.post(`/api${PAGE}`, async ({ request }) => {
      const body = await request.json() as SaveReaction;
      received.push({ method: 'POST', path: '/reactions', body });
      return save(9, body);
    }),
    http.put(`/api${PAGE}/:id`, async ({ params, request }) => {
      const body = await request.json() as SaveReaction;
      received.push({ method: 'PUT', path: `/reactions/${String(params.id)}`, body });
      return save(Number(params.id), body);
    }),
    http.delete(`/api${PAGE}/:id`, ({ params }) => {
      received.push({ method: 'DELETE', path: `/reactions/${String(params.id)}` });
      reactions = reactions.filter((each) => each.id !== Number(params.id));
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return { received, set: (next: Reaction[]) => { reactions = next; } };
};

const rows = () => within(screen.getByRole('list', { name: 'Reactions' })).getAllByRole('listitem');
const phrasesField = () => screen.findByLabelText('When someone writes');

describe('reactions', () => {
  it('shows each one with its phrases in quotes, and finds them by any of them', async () => {
    mockSession();
    mockReactions([HELLO, BYE]);
    renderApp(PAGE);
    expect(await screen.findByText('“buenas noches”')).toBeTruthy();
    expect(rows()).toHaveLength(2);
    expect(within(rows()[0]!).getByText('¡Hola, {USER.displayName}!')).toBeTruthy();
    expect(within(rows()[1]!).getByText('Waits 60 seconds between reactions')).toBeTruthy();

    await userEvent.type(screen.getByLabelText('Search'), 'NOCHES');
    await waitFor(() => expect(rows()).toHaveLength(1));
    await userEvent.type(screen.getByLabelText('Search'), ' nada');
    expect(await screen.findByText('No reaction matches the search.')).toBeTruthy();
  });

  it('explains how it differs from a command when there is none', async () => {
    mockSession();
    mockReactions([]);
    renderApp(PAGE);
    const comparison = await screen.findByRole('complementary', { name: 'Reaction or command' });
    expect(within(comparison).getByText('“hi everyone”')).toBeTruthy();
    expect(within(comparison).getByText('!socials')).toBeTruthy();
    expect(within(comparison).getByRole('link', { name: 'Create a command' }).getAttribute('href')).toBe(`/channels/${CHANNEL_ID}/commands/new`);
  });

  it('creates one with several phrases, says what is wrong, and links to it', async () => {
    mockSession();
    const api = mockReactions([BYE]);
    const { history } = renderApp(PAGE);
    await userEvent.click(await screen.findByRole('link', { name: 'New reaction' }));
    // With reactions already there, there is no first-time guide and the form is empty.
    expect((await phrasesField() as HTMLInputElement).value).toBe('');
    expect(screen.queryByRole('dialog')).toBeNull();

    await userEvent.type(await phrasesField(), 'chau');
    await writeTemplate('The bot does this', 'Hola');
    await userEvent.click(screen.getByRole('button', { name: 'Create reaction' }));
    expect(await findToast('Could not save reaction: Another reaction already uses the phrase “chau”.')).toBeTruthy();

    await userEvent.clear(await phrasesField());
    await userEvent.type(await phrasesField(), ' HOLA /  Buenas   Noches /');
    await userEvent.clear(screen.getByLabelText('Wait (seconds)'));
    await userEvent.click(screen.getByRole('button', { name: 'Create reaction' }));
    await waitFor(() => expect(history.location.pathname).toBe(PAGE));
    expect(api.received.at(-1)).toEqual({ method: 'POST', path: '/reactions', body: { phrases: ['hola', 'buenas noches'], action: 'Hola', description: '', cooldownSeconds: 30 } });
    await userEvent.click(within(screen.getByRole('region', { name: 'Notifications' })).getByRole('link', { name: /Reaction to “hola” added/ }));
    await waitFor(() => expect(history.location.pathname).toBe(`${PAGE}/9`));
  });

  it('shows which messages fire the phrases while they are typed', async () => {
    mockSession();
    mockReactions([BYE]);
    renderApp(`${PAGE}/new`);
    await userEvent.type(await phrasesField(), 'hola / gg');
    const form = within(screen.getByRole('form', { name: 'Reaction' }));
    expect(form.getByText('“hola”')).toBeTruthy();
    const messages = (title: string) => within(form.getByText(title).parentElement!).getAllByRole('definition').map((each) => each.textContent);
    expect(messages('Reacts to')).toEqual(['HOLA', 'hola everyone']);
    expect(messages('Does not react to')).toEqual(['chat, hola', 'holaaa', '!hola']);
    expect(form.getByText('“gg” is very short: it may react to messages about something else.')).toBeTruthy();
  });

  it('does not let a command be written as a phrase, and offers to create it', async () => {
    mockSession();
    mockReactions([BYE]);
    renderApp(`${PAGE}/new`);
    await userEvent.type(await phrasesField(), 'hola / !redes');
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain('“!redes” starts like a command.');
    expect(within(alert).getByRole('link', { name: 'Create a command' }).getAttribute('href')).toBe(`/channels/${CHANNEL_ID}/commands/new`);
    expect((screen.getByRole('button', { name: 'Create reaction' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('edits one', async () => {
    mockSession();
    const api = mockReactions([HELLO]);
    renderApp(PAGE);
    await userEvent.click(await screen.findByRole('link', { name: 'Edit “hola”' }));
    expect(await screen.findByRole('heading', { level: 1, name: '“hola”' })).toBeTruthy();
    expect((await phrasesField() as HTMLInputElement).value).toBe('hola / buenas noches');
    expect(await templateValue('The bot does this')).toBe('¡Hola, {USER.displayName}!');
    await userEvent.type(await phrasesField(), ' / holi');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await findToast('Reaction to “hola” saved')).toBeTruthy();
    expect(api.received).toEqual([{ method: 'PUT', path: '/reactions/1', body: { phrases: ['hola', 'buenas noches', 'holi'], action: '¡Hola, {USER.displayName}!', description: 'Saludo', cooldownSeconds: 30 } }]);
    expect(await screen.findByText('“holi”')).toBeTruthy();
  });

  it('deletes one after confirming and reloads on changes from elsewhere', async () => {
    mockSession();
    const api = mockReactions([HELLO, BYE]);
    const events = mockPanelEvents();
    renderApp(PAGE);
    await userEvent.click(await screen.findByRole('button', { name: 'Delete “hola”' }));
    await userEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await findToast('Reaction to “hola” deleted')).toBeTruthy();
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(api.received).toEqual([{ method: 'DELETE', path: '/reactions/1' }]);

    await waitFor(() => expect(events.clients).toHaveLength(1));
    api.set([]);
    events.send({ type: 'channel.changed', channelId: CHANNEL_ID, resource: 'reactions' });
    expect(await screen.findByText('No reactions yet.')).toBeTruthy();
  });

  it('downloads the export archive of one, only for the broadcaster', async () => {
    mockSession();
    mockReactions([HELLO]);
    network.use(http.get(`/api/channels/${SESSION.channels[1]!.id}/reactions`, () => HttpResponse.json([HELLO])));
    const { saved } = mockExportDownload('reactions/1');
    renderApp(PAGE);
    await userEvent.click(await screen.findByRole('button', { name: 'Export “hola”' }));
    await waitFor(() => expect(saved.map(({ name }) => name)).toEqual(['runge-bot-reaction-1.zip']));

    await chooseOption('Channel', 'friend (moderator)');
    await userEvent.click(await screen.findByRole('link', { name: 'Reactions' }));
    expect(await screen.findByRole('link', { name: 'Edit “hola”' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Export “hola”' })).toBeNull();
  });

  it('says when a reaction does not exist', async () => {
    mockSession();
    mockReactions([]);
    renderApp(`${PAGE}/77`);
    expect((await screen.findByRole('alert')).textContent).toBe('That reaction was not found.');
  });

  describe('first-time guide', () => {
    const openFirst = async () => {
      mockSession();
      const api = mockReactions([]);
      renderApp(PAGE);
      await screen.findByText('No reactions yet.');
      await userEvent.click(screen.getByRole('link', { name: 'New reaction' }));
      return api;
    };

    it('starts with a greeting, explains each part, and never comes back once one is created', async () => {
      const scrolled: Array<string | undefined> = [];
      vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(function (this: HTMLElement) { scrolled.push(this.dataset.firstCreate); });
      const api = await openFirst();
      const guide = within(await screen.findByRole('dialog', { name: 'Choose what it reacts to' }));
      expect((await phrasesField() as HTMLInputElement).value).toBe('hi / hello / good evening');
      expect(await templateValue('The bot does this')).toBe('Hi, {USER.displayName}! Welcome to the stream 💜');
      const seen = [guide.getByRole('heading').textContent];
      for (let step = 2; step <= 4; step += 1) {
        await userEvent.click(guide.getByRole('button', { name: 'Next' }));
        seen.push(guide.getByRole('heading').textContent);
        const target = ['reply', 'variables', 'save'][step - 2];
        await waitFor(() => expect(scrolled.at(-1)).toBe(`reactions-${target}`));
      }
      expect(seen).toEqual(['Choose what it reacts to', 'Choose what the bot does', 'Personalize with variables and functions', 'Save and try it in chat']);

      await userEvent.click(screen.getByRole('button', { name: 'Create reaction' }));
      expect(await findToast('Reaction to “hi” added')).toBeTruthy();
      expect(api.received[0]!.body).toEqual({ phrases: ['hi', 'hello', 'good evening'], action: 'Hi, {USER.displayName}! Welcome to the stream 💜', description: '', cooldownSeconds: 30 });
      expect(localStorage.getItem(`runge_bot_manual_reactions_created:${CHANNEL_ID}`)).toBe('1');

      await userEvent.click(await screen.findByRole('link', { name: 'New reaction' }));
      expect((await phrasesField() as HTMLInputElement).value).toBe('');
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('does not come back after skipping it, and keeps the greeting it had written', async () => {
      await openFirst();
      await userEvent.click(await screen.findByRole('button', { name: 'Skip guide' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect((await phrasesField() as HTMLInputElement).value).toBe('hi / hello / good evening');
      await userEvent.click(screen.getByRole('button', { name: 'Create reaction' }));
      await findToast('Reaction to “hi” added');
      expect(localStorage.getItem(`runge_bot_manual_reactions_guide_dismissed:${CHANNEL_ID}`)).toBe('1');
    });
  });
});
