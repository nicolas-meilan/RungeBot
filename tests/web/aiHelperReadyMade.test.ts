import { describe, expect, it } from 'vitest';
import { aiHelperReadyMadeSchema } from '@runge-bot/contracts/aiHelper';
import { asksForAlert, matchEvents, readyMadeFor } from '../../apps/web/src/aiHelper/readyMade';
import { EVENT_PRESET_KEYS } from '../../apps/web/src/content/events/eventPresets';

// What the panel already has for the events a message to the AI helper speaks of.

describe('the events and alerts that go with a message', () => {
  it.each([
    ['cuando alguien me sigue, saludalo', ['onfollow']],
    ['Alertas para subs y bits', ['onsub', 'onbits']],
    ['Thank whoever gifts subs', ['onsub', 'ongift']],
    ['Agradecé las resubs', ['onresub']],
    ['Avisá cuando arranque el stream', ['onstreamonline']],
    ['Un comando que diga cuántos seguidores tengo', []],
    ['Creá un comando !hola', []],
  ])('%s: %j', (text, events) => {
    expect(matchEvents(text)).toEqual(events);
  });

  it('fit what the server takes, in the language of the message', () => {
    const canvas = { width: 1920, height: 1080 };
    for (const [text, says] of [['Agradece los follows', 'Gracias'], ['Thank the follows', 'Thanks']] as const) {
      const all = readyMadeFor(text, [...EVENT_PRESET_KEYS], canvas, 'es');
      for (const each of all) expect(aiHelperReadyMadeSchema.safeParse(each).success, each.event).toBe(true);
      expect(all[0]!.action).toContain(says);
      expect(all.filter(({ alert }) => alert).map(({ event }) => event)).toEqual(['onfollow', 'onsub', 'onresub', 'ongift', 'onbits', 'onraid']);
    }
    expect(readyMadeFor('Agradece los follows', ['onfollow'], undefined, 'es')[0]).not.toHaveProperty('alert');
    expect([asksForAlert('Con una alerta'), asksForAlert('En el chat')]).toEqual([true, false]);
  });
});
