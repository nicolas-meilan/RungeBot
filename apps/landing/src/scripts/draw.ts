/** The draw of the battle giveaway of the site (picker.ts): the names, and their order. */

export const MAX_NAMES = 500;
const MAX_LENGTH = 25;
/** The fight, without the few seconds of its end. */
export const SECONDS = 30;
export const COLORS = ['#ff6f61', '#5fb0ff', '#7fdc6b', '#ffb84d', '#c77dff', '#ff8ad8', '#4fe0c8', '#f5e663'];

/** One name per line or comma. A repeated one stays, numbered: the battle tells people apart by name. */
export function parseNames(text: string): string[] {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const line of text.split(/[\n,]/)) {
    const name = line.trim().slice(0, MAX_LENGTH).trim();
    if (!name) continue;
    let unique = name;
    for (let n = 2; seen.has(unique.toLowerCase()); n++) unique = `${name} ${n}`;
    seen.add(unique.toLowerCase());
    names.push(unique);
    if (names.length === MAX_NAMES) break;
  }
  return names;
}

/** A whole number from 0 to `below` - 1, every one with the same chance. */
export function randomBelow(below: number): number {
  const values = new Uint32Array(1);
  const limit = 2 ** 32 - (2 ** 32 % below);
  do crypto.getRandomValues(values); while (values[0]! >= limit);
  return values[0]! % below;
}

/** A copy in a random order. */
export function shuffle<T>(items: readonly T[]): T[] {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i--) {
    const k = randomBelow(i + 1);
    [list[i], list[k]] = [list[k]!, list[i]!];
  }
  return list;
}
