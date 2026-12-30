import { describe, expect, it } from 'vitest';
import { matchPresets, messageLanguage, presetsFor } from '../../apps/web/src/aiHelper/presetMatches';
import { twitchPresets } from '../../apps/web/src/content/commands/twitchPresets';

const idsFor = (text: string) => matchPresets(text).map(({ id }) => id);

describe('the presets a message may ask for', () => {
  it.each(twitchPresets('es').map(({ id, command }) => [id, command.aliases[0]!]))('finds %s by its name alone', (id, alias) => {
    expect(matchPresets(`Haceme un comando !${alias}`)[0]).toMatchObject({ id, exact: true, whole: true });
  });

  it.each([
    ['quiero un comando para cambiar el título del stream', 'title'],
    ['haceme un comando para ver hace cuánto estoy en vivo', 'uptime'],
    ['comando para desbanear', 'unban'],
    ['comando para sacarle el ban a alguien', 'unban'],
    ['comando para sacarle el mod a alguien', 'unmod'],
    ['comando para cerrar la encuesta', 'end-poll'],
    ['un comando para hacerle un shoutout a otro streamer', 'shoutout'],
    ['comando que muestre cuántos viewers hay', 'viewers'],
    ['a command that opens a prediction', 'prediction'],
    ['un !dado que tire un número del 1 al 6', 'dice'],
    ['can you make a command to clear the chat?', 'clear-chat'],
  ])('finds what "%s" asks for', (text, id) => {
    expect(idsFor(text)).toContain(id);
    expect(matchPresets(text).every(({ exact }) => !exact)).toBe(true);
  });

  it.each([
    'haceme un comando !hola que salude', 'un !sorteador que diga un número del 1 al 6', '¿cómo funciona !followage?', 'borrá !ban',
    'cambiá el comando !titulo para que lo usen los vips', 'sacá el modo lento del comando !hola', 'comando !titulo que diga: El faro', 'gracias!',
    'cada 20 minutos recordá en el chat que me sigan', 'mostrá en pantalla un texto cuando me hacen un raid', 'when someone raids me, thank them',
    'comando !color que elija al azar entre rojo, verde y azul',
  ])('finds none for "%s"', (text) => expect(idsFor(text)).toEqual([]));

  it('knows when the message asks for something else too', () => {
    const whole = (text: string) => matchPresets(text)[0]!.whole;
    expect(whole('un comando para cambiar el título')).toBe(true);
    expect(whole('haceme un !followage y un !hola')).toBe(false);
    expect(whole('un !followage con una alerta')).toBe(false);
    expect(whole('un !followage con espera')).toBe(false);
    expect(whole('a !followage with a wait')).toBe(false);
    expect(whole('un !followage pero solo para subs')).toBe(false);
    expect(whole('chat solo para seguidores')).toBe(true);
  });

  it('looks in each part of a message that asks for several commands', () => {
    const parts = (text: string) => matchPresets(text).filter(({ exact }) => exact).map(({ id, part, whole }) => [id, part, whole]);
    expect(parts('haceme !followage, !uptime y !so')).toEqual([
      ['followage', 'haceme !followage', true], ['uptime', '!uptime', true], ['shoutout-text', '!so', true],
    ]);
    expect(parts('quiero !viewers y que salga una alerta en pantalla')).toEqual([['viewers', 'quiero !viewers', false]]);
    expect(parts('a !title and a !quiz')).toEqual([['title', 'a !title', false]]);
    expect(matchPresets('un comando para banear y otro para desbanear').map(({ id }) => id)).toEqual(expect.arrayContaining(['ban', 'unban']));
  });

  it('leaves alone a command of the channel that something else is asked about', () => {
    const own = { id: 1, aliases: ['so'], definition: { response: 'x' }, description: '', allowedRoles: ['BASIC'], isSubcommand: false, counter: 0 };
    const offered = (text: string) => presetsFor(text, matchPresets(text), [own], 'es', () => (key) => key).map(({ id }) => id);
    expect(offered('hacé que !so también muestre una alerta')).not.toContain('shoutout-text');
    expect(offered('creá !so')[0]).toBe('shoutout-text');
  });

  it('keeps the name the message gives the command', () => {
    expect(matchPresets('el comando !tiempo que muestre hace cuánto me sigue')[0]).toMatchObject({ alias: 'tiempo' });
    expect(matchPresets('un !juego para cambiar la categoría')[0]).not.toHaveProperty('alias');
  });

  it('tells the language of the message', () => {
    expect(messageLanguage('haceme un comando para banear', 'en')).toBe('es');
    expect(messageLanguage('make me a command to ban people', 'es')).toBe('en');
    expect(messageLanguage('!uptime', 'es')).toBe('es');
  });
});
