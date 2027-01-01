import { describe, expect, it } from 'vitest';
import { MAX_NAMES, parseNames, shuffle } from '../../../apps/landing/src/scripts/draw';

describe('the names of the battle giveaway of the site', () => {
  it('takes one per line or comma, and numbers the repeated ones', () => {
    expect(parseNames(' Sofi \n\nLucho, sofi\nSofi')).toEqual(['Sofi', 'Lucho', 'sofi 2', 'Sofi 3']);
  });

  it('keeps names short and stops at the limit', () => {
    expect(parseNames('x'.repeat(40))).toEqual(['x'.repeat(25)]);
    expect(parseNames(Array.from({ length: MAX_NAMES + 5 }, (_, i) => `n${i}`).join('\n'))).toHaveLength(MAX_NAMES);
  });

  it('shuffles without losing anybody, and anybody can come first', () => {
    const names = ['a', 'b', 'c'];
    const firsts = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const order = shuffle(names);
      expect([...order].sort()).toEqual(names);
      firsts.add(order[0]!);
    }
    expect(firsts).toEqual(new Set(names));
  });
});
