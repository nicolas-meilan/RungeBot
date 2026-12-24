import { describe, expect, it } from 'vitest';
import { languageOf } from '@runge-bot/core/services/aiHelper/language';

const UNKNOWN = 'the language of the person\'s message';

describe('languageOf', () => {
  it.each([
    ['cuando alguien me siga, que aparezca una alerta', 'Spanish'],
    ['un comando !hype que muestre HYPE en pantalla', 'Spanish'],
    ['pasame la receta de la tortilla de papas', 'Spanish'],
    ['a !weather command: they type a city and the bot tells the weather there', 'English'],
    ['I want mods to save quotes with !addquote', 'English'],
    ['quando alguém me seguir, mostra uma mensagem com o nome', UNKNOWN],
    ['quand quelqu’un me suit, affiche une alerte avec son nom', UNKNOWN],
    ['!followage', UNKNOWN],
  ])('%s: %s', (text, language) => {
    expect(languageOf([text])).toBe(language);
  });

  it('keeps the one of the conversation when the last message has none', () => {
    expect(languageOf(['haceme un comando con mis redes', 'instagram.com/nico'])).toBe('Spanish');
    expect(languageOf(['haceme un comando', 'and now show it to the mods'])).toBe('English');
  });
});
