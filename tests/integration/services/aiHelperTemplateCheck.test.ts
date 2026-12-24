import { beforeEach, describe, expect, it } from 'vitest';
import { checkActionTemplate, checkAlertText, checkCommandTemplates, checkKnownLinks } from '@runge-bot/core/services/aiHelper/templateCheck';
import { getEventFields } from '@runge-bot/core/services/aiHelper/eventFields';
import type { ChatCommandRequest } from '@runge-bot/core/services/chatCommandExecutor';
import { allExamples } from '../../../apps/web/src/docs/pages';
import { EVENTS, eventVariablesFor } from '../../../apps/web/src/docs/reference';
import { RECIPES } from '../../../apps/web/src/docs/recipes';
import { bootApp, getBootedRepos, getBootedServices, OWNER_USER_ID } from '../../helpers/app';
import { applySteps } from '../../helpers/docs';

// What the AI helper writes is rehearsed before it is saved: what would not work is rejected, and all that works passes.

const target = () => ({ channelId: OWNER_USER_ID, repos: getBootedRepos() });

const check = (response: string, request?: Partial<ChatCommandRequest>, isSubcommand = false) => checkCommandTemplates(target(), {
  aliases: ['prueba'],
  definition: { response, ...(request ? { request: { method: 'GET', url: 'https://api.test/x', headers: {}, error: 'No', ...request } } : {}) },
  isSubcommand,
});

beforeEach(async () => {
  await bootApp();
});

describe('AI helper template check', () => {
  beforeEach(async () => {
    await getBootedServices().lists.saveList(OWNER_USER_ID, 'participantes');
    await getBootedServices().commands.addCommand(OWNER_USER_ID, ['hola'], { response: 'Hola' });
  });

  it('knows the fields of each event that the guide documents', () => {
    const documented = (source: 'eventsub' | 'powerup', key: string) => eventVariablesFor(source, key).map(({ name }) => name.slice('DATA.'.length)).sort();
    for (const { key } of EVENTS) expect([...getEventFields(key)].sort(), key).toEqual(documented('eventsub', key));
    expect([...getEventFields('hidratate')].sort()).toEqual(documented('powerup', 'hidratate'));
    expect(() => checkAlertText('{DATA.cantidad}', { eventKey: 'onraid' })).toThrow(/does not exist in onraid/);
    expect(() => checkAlertText('{DATA.reward.title}', { eventKey: 'hidratate' })).not.toThrow();
  });

  it.each([
    ['{random.pick=(participantes)} ¡Felicidades {USER.displayName}! {list.clear=participantes}', /no function random\.pick/],
    ['{list.clear=participantes}', /no function list\.clear/],
    ['{cleanlist=participantes}', /badly written/],
    ['{random=(1,6)+1}', /closes before/],
    ['{if=({VALUE} == 1 / sí / {winner=(x)})}', /no function winner/],
    ['{if=({USER.username} == streamer / sí / no)}', /streamer is not a variable.*Quote it/],
    ['{if=({VALUE} / sí / no)}', /comparison operator/],
    ['{USER.name}', /USER has: username, displayName/],
    ['{user.name}', /user\.name is not a variable/],
    ['{API_KEY}', /API_KEY is not a variable/],
    ['{silent=({LIST.participantes.increase(total, 1)})}', /only reads the lists.*changes of save_command/],
    ['{silent=(Hola)}', /writes nothing and does nothing/],
    ['Ganó {random=({LIST.participantes.value})}, ¡felicidades {random=({LIST.participantes.value})}!', /each random picks again/],
    ['Son las {TIMESTAMP}', /milliseconds nobody can read/],
    ['{if=(1 == 1 && 2 == 2 / sí / no)}', /one comparison, without &&/],
    ['{VALUE.name}', /\{VALUE} is a single value/],
    ['{separator=({LIST.participantes.find(key).value}, ", ")}', /looks for one item called "key".*sortlist/],
    ['{alert=(!prueba)}', /an alert shows by itself/],
    ['{request=(https://api.test)}', /goes in the request of save_command/],
    ['{TIMER_NAME}', /no value here/],
    ['{ENDPOINT_RESPONSE.x}', /no value here/],
    ['{LIST.otra.value}', /no list otra/],
    ['{LIST.participantes.length}', /does not exist/],
    ['{LIST.participantes.value.length}', /does not exist/],
    ['{LIST.participantes.random}', /does not exist/],
    ['{addlistitem=(otra, x)}', /no list otra/],
    ['{addlistitem=(participantes)}', /takes 2 values/],
    ['{addlistitem=(participantes, {"key":"a" "value":"b"})}', /not valid JSON/],
    ['{math=(hola + 1)}', /invalid value/],
    ['{random=(1,hola)}', /two numbers or two texts/],
    ['{command=(!nada)}', /no command !nada/],
    ['{command=(!prueba)}', /cannot call itself.*its alert, that shows by itself/],
    ['{delay=(hola)}', /delay requires/],
    ['Hola {USER.displayName', /never closed/],
  ])('rejects %s', async (response, reason) => {
    await expect(check(response)).rejects.toThrow(reason);
  });

  it.each([
    '🎉 ¡Felicidades {random=({LIST.participantes.value})}! {silent=({cleanlist=(participantes)})}',
    '{if=({LIST.participantes.value.0} == void / No hay nadie / Ganó {random=({LIST.participantes.value})})}',
    '{math=(10 / ({n} - 1))} {random=(5,{n})}',
    '{random=(✅ Sí,❌ No)} {random=(a,b)} {random=(a,b,{USER.displayName})} {random=({USER.displayName},nadie)}',
    '{if=({USER.username} == "streamer" / sí / no)} {if=({DATA.is_gift} == true / regalo / no)}',
    '{command=(!hola {VALUE})} {sortlist=({LIST.participantes.value}, {LIST.participantes.puntos}, " | ", desc, number, numbered)}',
    '{LIST.participantes.find({USER.username}).puntos}',
    '{sortlist=({LIST.participantes.key}, {LIST.participantes.value}, " | ", desc, number, numbered)}',
  ])('accepts %s', async (response) => {
    await expect(check(response)).resolves.toBeDefined();
  });

  it('checks each part of a request with its own variables', async () => {
    await expect(check('{ENDPOINT_RESPONSE.data.0.id}', {
      url: 'https://api.test/x?id={TWITCH_BROADCASTER_ID}&q={texto}', headers: { Authorization: '{MI_CLAVE}' }, error: 'Falló {ENDPOINT_ERROR.status}',
    })).resolves.toBeDefined();
    await expect(check('{ENDPOINT_RESPONSE}', { url: 'https://api.test/{urlencode=({VALUE})}' })).rejects.toThrow(/request would not work.*no function urlencode/);
    await expect(check('{ENDPOINT_RESPONSE}', { error: '{ENDPOINT_RESPONSE.x}' })).rejects.toThrow(/request\.error/);
  });

  it('checks what is known of the Twitch API, and that the answer is shown', async () => {
    const helix = (path: string) => ({ url: `https://api.twitch.tv/${path}` });
    const followers = helix('helix/channels/followers?broadcaster_id={TWITCH_BROADCASTER_ID}&user_id={USER.id}');
    await expect(check('{ENDPOINT_RESPONSE.data.0.followed_at} {ENDPOINT_RESPONSE.total}', followers)).resolves.toBeDefined();
    await expect(check('{ENDPOINT_RESPONSE.data.0.since}', followers)).rejects.toThrow(/does not exist in channels\/followers.*followed_at/);
    await expect(check('{ENDPOINT_RESPONSE.total}', helix('helix/channels/followers'))).rejects.toThrow(/needs the parameter broadcaster_id/);
    await expect(check('{ENDPOINT_RESPONSE.total}', helix('helix/channels?broadcaster_id={BROADCASTER}'))).rejects.toThrow(/takes an ID/);
    await expect(check('{ENDPOINT_RESPONSE.data.0.id}', helix('helix/games?name='))).rejects.toThrow(/name is empty/);
    await expect(check('{ENDPOINT_RESPONSE.total}', helix('users'))).rejects.toThrow(/is in https:\/\/api\.twitch\.tv\/helix\//);
    await expect(check('{ENDPOINT_RESPONSE.total}', helix('helix/users/follows?to_id=1'))).rejects.toThrow(/removed users\/follows/);
    // What is not known is not looked at.
    await expect(check('{ENDPOINT_RESPONSE.data.0.x}', helix('helix/polls?broadcaster_id={TWITCH_BROADCASTER_ID}'))).resolves.toBeDefined();
    await expect(check('Buscando...', {})).rejects.toThrow(/does not show what the request answers/);
    await expect(check('{silent=({ENDPOINT_RESPONSE.x})}', {})).resolves.toBeDefined();
  });

  it('knows what each action has, and that none sends a request', async () => {
    await expect(checkActionTemplate(target(), 'event', 'Gracias {DATA.user_name}: {MESSAGE}')).resolves.toBeDefined();
    await expect(checkActionTemplate(target(), 'timer', 'Hola {DATA.user_name}')).rejects.toThrow(/DATA} has no value here/);
    await expect(checkActionTemplate(target(), 'timer', 'Hola {nombre}')).rejects.toThrow(/nombre is not a variable/);
    await expect(checkActionTemplate(target(), 'reaction', 'Hola {USER.displayName}: {VALUE}')).resolves.toBeDefined();
    await expect(checkActionTemplate(target(), 'event', '{if=({DATA.reward.title} == Agua / A tomar / )}', 'onpowerupclaim')).rejects.toThrow(/source "reward", event "Agua"/);
    await expect(checkActionTemplate(target(), 'expiration', '{ITEM.value} salió de {LIST_NAME}')).resolves.toBeDefined();
    await expect(checkActionTemplate(target(), 'event', 'url=(https://api.test GET response="x")')).rejects.toThrow(/cannot send a request/);
    await expect(checkActionTemplate(target(), 'event', '{"response":"x"}')).rejects.toThrow(/cannot send a request/);
  });

  it('rejects links and accounts the person did not give', () => {
    const known = 'Mi instagram es nico.stream, el discord https://discord.gg/AbC12 y en X soy @nico_x';
    for (const text of [
      'IG: https://www.instagram.com/nico.stream/ | https://discord.gg/AbC12! | https://x.com/nico_x | @nico_x',
      'Mirá https://twitch.tv/streamer y https://twitch.tv/{DATA.from_broadcaster_user_login} @{USER.username} @streamer',
      'Sin links. 50/50, a las 20:00.',
    ]) expect(() => checkKnownLinks(text, known, 'streamer'), text).not.toThrow();
    for (const text of ['https://instagram.com/tu_usuario', 'instagram.com/streamer', 'Seguime: @miusuario', 'www.mipagina.com']) {
      expect(() => checkKnownLinks(text, known, 'streamer'), text).toThrow(/did not give you/);
    }
  });

  it('rejects functions and unknown variables in an alert', () => {
    expect(() => checkAlertText('{USER.displayName}: {DATA.viewers}\n{RESPONSE}')).not.toThrow();
    for (const text of ['{random=(1,6)}', '{nombre}', '{LIST.cola.value}', '{USER.name}', '{USER.displayName']) expect(() => checkAlertText(text), text).toThrow();
  });
});

describe('every documented template', () => {
  const setups = [
    ...allExamples().map(({ language, page, index, example }) => ({ name: `${language}/${page} ${index}`, steps: example.steps ?? [] })),
    ...RECIPES.flatMap((recipe) => (['es', 'en'] as const).map((language) => ({ name: `${language} ${recipe.id}`, steps: recipe.content[language].steps }))),
  ];

  it.each(setups)('passes the check: $name', async ({ steps }) => {
    await applySteps(steps.filter(({ kind }) => ['command', 'event', 'timer', 'list'].includes(kind)));
    const repos = getBootedRepos();
    for (const command of repos.chatCommands.getChatCommands(OWNER_USER_ID, { includeSubcommands: true })) await checkCommandTemplates(target(), command);
    for (const step of steps) {
      if (step.kind === 'event' || step.kind === 'timer') await checkActionTemplate(target(), step.kind, step.action, step.kind === 'event' ? step.key : undefined);
      if (step.kind === 'list' && step.expiration?.action) await checkActionTemplate(target(), 'expiration', step.expiration.action);
    }
  });
});
