import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import type { Command } from '@runge-bot/contracts/channels';
import { starterCommands } from '../../apps/web/src/channel/StarterPack';
import { twitchPreset } from '../../apps/web/src/content/commands/twitchPresets';
import { chooseLanguage } from '../../apps/web/src/i18n';
import { mockSession, mockStatus, network, renderApp, SESSION } from './helpers';

const CHANNEL_ID = '00000000-0000-4000-8000-000000000001';

describe('first-run starter pack', () => {
  it('adds the complete localized preset, uses explicit Twitch auth headers, and hides the home entry when done', async () => {
    const channel = { ...SESSION.channels[0]!, broadcasterConnected: false, ready: false, bot: null };
    mockSession({ ...SESSION, channels: [channel] });
    mockStatus({ running: false, online: false, paused: null });
    const commands: Array<Record<string, unknown>> = [];
    const events: Array<{ key: string; action: string }> = [];
    const lists: string[] = [];
    network.use(
      http.get(`/api/channels/${CHANNEL_ID}/commands`, () => HttpResponse.json([])),
      http.get(`/api/channels/${CHANNEL_ID}/events`, () => HttpResponse.json([])),
      http.get(`/api/channels/${CHANNEL_ID}/timers`, () => HttpResponse.json([])),
      http.get(`/api/channels/${CHANNEL_ID}/lists`, () => HttpResponse.json([])),
      http.post(`/api/channels/${CHANNEL_ID}/commands`, async ({ request }) => {
        const body = await request.json() as Record<string, unknown>;
        commands.push(body);
        const aliases = body.aliases as string[];
        return HttpResponse.json({ ...body, id: commands.length, aliases: aliases.map((alias) => alias.toLowerCase()), description: body.description ?? '', allowedRoles: body.allowedRoles ?? ['BASIC'], isSubcommand: body.isSubcommand ?? false }, { status: 201 });
      }),
      http.put(`/api/channels/${CHANNEL_ID}/events/eventsub/:eventKey`, async ({ params, request }) => {
        const body = await request.json() as { action: string };
        events.push({ key: String(params.eventKey), action: body.action });
        return HttpResponse.json({ sourceType: 'eventsub', eventKey: String(params.eventKey), action: body.action, description: '' });
      }),
      http.put(`/api/channels/${CHANNEL_ID}/lists/:name`, ({ params }) => {
        lists.push(String(params.name));
        return new HttpResponse(null, { status: 204 });
      }),
    );

    // Choosing the preset language must not change the panel language.
    chooseLanguage('en', SESSION.user.id);
    renderApp(`/channels/${CHANNEL_ID}`);
    const firstRun = await screen.findByRole('dialog', { name: 'Your channel is ready for its first setup' });
    expect(firstRun.style.zIndex).toBe('1000');
    const modalLanguage = within(firstRun).getByRole('combobox', { name: 'Language' });
    await userEvent.click(modalLanguage);
    const languageOptions = await screen.findAllByRole('option');
    expect(languageOptions).toHaveLength(2);
    expect(screen.getByRole('option', { name: 'English' })).toBeTruthy();
    expect(screen.getByRole('listbox').parentElement?.style.zIndex).toBe('1001');
    await userEvent.click(await screen.findByRole('option', { name: 'Español' }));
    await userEvent.click(within(firstRun).getByRole('button', { name: 'Yes, review it' }));

    const review = await screen.findByRole('dialog', { name: 'Review your starter pack' });
    expect(screen.getByRole('heading', { name: 'Review your starter pack' })).toBeTruthy();
    expect(review.textContent).toContain('¡Bienvenido al canal, {DATA.user_name}!');
    expect(review.textContent).toContain('¡Gracias, usuario anónimo, por regalar una suscripción!');
    expect(review.textContent).toContain('{DATA.is_anonymous} == true');
    expect(review.textContent).toContain('{DATA.user_name} == void');
    expect(review.textContent).toContain('!followage');
    expect(review.textContent).not.toContain('!followacho');
    expect(review.textContent).not.toContain('!hola');
    const reviewLanguage = within(review).getByRole('combobox', { name: 'Language' });
    await userEvent.click(reviewLanguage);
    await userEvent.click(await screen.findByRole('option', { name: 'English' }));
    expect(review.textContent).toContain('Thanks, anonymous user, for gifting a subscription!');
    await userEvent.click(reviewLanguage);
    await userEvent.click(await screen.findByRole('option', { name: 'Español' }));
    await userEvent.click(within(review).getByRole('button', { name: 'Add all items' }));

    await waitFor(() => expect(commands).toHaveLength(6));
    await waitFor(() => expect(events).toHaveLength(5));
    expect(lists).toEqual(['lista']);
    const byAlias = new Map(commands.map((command) => [(command.aliases as string[])[0], command]));
    expect([...byAlias.keys()]).toEqual(expect.arrayContaining(['unirme', 'salir', 'followage', 'titulo', 'idjuego', 'juego']));
    expect((byAlias.get('followage')!.aliases as string[])).toEqual(['followage']);
    expect((byAlias.get('followage')!.definition as { request: { headers: Record<string, string> } }).request.headers).toEqual({
      Authorization: 'Bearer {TWITCH_USER_ACCESS_TOKEN}', 'Client-Id': '{TWITCH_APP_CLIENT_ID}',
    });
    expect((byAlias.get('titulo')!.definition as { request: { headers: Record<string, string> } }).request.headers.Authorization).toBe('Bearer {TWITCH_USER_ACCESS_TOKEN}');
    expect((byAlias.get('juego')!.definition as { request: { headers: Record<string, string> } }).request.headers.Authorization).toBe('Bearer {TWITCH_USER_ACCESS_TOKEN}');
    expect((byAlias.get('idjuego')!.definition as { request: { headers: Record<string, string> } }).request.headers.Authorization).toBe('Bearer {TWITCH_BOT_ACCESS_TOKEN}');
    expect((byAlias.get('unirme')!.definition as { response: string }).response).toContain('{LIST.lista.ison}');
    expect((byAlias.get('unirme')!.definition as { response: string }).response).toContain('la lista está cerrada');
    expect((byAlias.get('unirme')!.definition as { response: string }).response).toContain('ya estás en la lista');
    expect(events.map(({ key }) => key)).toEqual(['onfollow', 'onsub', 'ongift', 'onbits', 'onraid']);
    expect(events.find(({ key }) => key === 'ongift')?.action).toBe('{if=({DATA.is_anonymous} == true / ¡Gracias, usuario anónimo, por regalar una suscripción! / {if=({DATA.user_name} == void / ¡Gracias, usuario anónimo, por regalar una suscripción! / {if=({DATA.user_name} == "" / ¡Gracias, usuario anónimo, por regalar una suscripción! / ¡Gracias {DATA.user_name} por regalar una suscripción!)})})}');
    expect(screen.queryByRole('button', { name: 'Abrir configuración del preset' })).toBeNull();
    expect(await screen.findByRole('dialog', { name: 'Choose your language' })).toBeTruthy();
  });

  it('fits its presets to the commands of the channel', () => {
    const { command, subcommands: [gameId] } = twitchPreset('es', 'category');
    const other = { id: 1, aliases: ['idjuego'], definition: { response: 'x' }, description: '', allowedRoles: ['BASIC'], isSubcommand: false };
    const names = (stored: Command[]) => starterCommands('es', 'lista', stored).map(({ aliases }) => aliases[0]);
    expect(names([])).toContain('idjuego');
    expect(names([other])).toContain('idjuego2');
    expect(JSON.stringify(starterCommands('es', 'lista', [other]))).toContain('(!idjuego2 {juego})');
    // Its own name is taken: no subcommand for a command that is not added.
    expect(names([{ ...other, aliases: ['categoria'] }])).not.toContain(gameId!.aliases[0]);
    expect(command.aliases).toContain('categoria');
  });

  it('records a no decision and does not reopen the automatic prompt', async () => {
    const channel = { ...SESSION.channels[0]!, broadcasterConnected: false, ready: false, bot: null };
    mockSession({ ...SESSION, channels: [channel] });
    mockStatus({ running: false, online: false, paused: null });
    network.use(
      http.get(`/api/channels/${CHANNEL_ID}/commands`, () => HttpResponse.json([])),
      http.get(`/api/channels/${CHANNEL_ID}/events`, () => HttpResponse.json([])),
      http.get(`/api/channels/${CHANNEL_ID}/timers`, () => HttpResponse.json([])),
      http.get(`/api/channels/${CHANNEL_ID}/lists`, () => HttpResponse.json([])),
    );
    renderApp(`/channels/${CHANNEL_ID}`);
    expect(await screen.findByRole('dialog', { name: 'Your channel is ready for its first setup' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'No, maybe later' }));
    expect(await screen.findByRole('dialog', { name: 'Choose your language' })).toBeTruthy();
    expect(localStorage.getItem(`runge_bot_starter_pack_prompted:${CHANNEL_ID}`)).toBe('1');
  });
});
