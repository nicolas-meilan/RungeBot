/**
 * The battle giveaway of the site: it shuffles the pasted names, hands them to the real battle page (apps/giveaways, the
 * one the overlay opens) in a frame, and shows who won. Everything happens in the browser: the names are sent nowhere.
 */

import { LATEST_RELEASE_API_URL, MICROSOFT_STORE_URL } from '../links';
import { setUpDownloads } from './download';
import { COLORS, SECONDS, parseNames, randomBelow, shuffle } from './draw';

/** The face of someone without a picture: their initial on their color. */
function initialAvatar(name: string, color: string): string {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 70;
  const context = canvas.getContext('2d');
  if (!context) return '';
  context.fillStyle = color;
  context.fillRect(0, 0, 70, 70);
  context.fillStyle = '#17121f';
  context.font = '900 44px system-ui, sans-serif';
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillText((Array.from(name)[0] ?? '').toUpperCase(), 35, 38);
  return canvas.toDataURL('image/png');
}

/** The message that starts the fight. The first of `players` wins, so the order is drawn here. */
export function fightMessage(names: readonly string[], lang: string, volume: number) {
  const players = shuffle(names).map((name, index) => {
    const color = COLORS[index % COLORS.length]!;
    return { name, color, avatar: initialAvatar(name, color) };
  });
  return {
    type: 'RUNGE_BATTLE', v: 1, phase: 'fight', lang, volume, title: '', players,
    round: String(randomBelow(1_000_000_000)), seconds: SECONDS, cry: 0,
  };
}

export function setUpPicker(root: HTMLElement): void {
  const find = <T extends HTMLElement = HTMLElement>(name: string): T => root.querySelector<T>(`[data-${name}]`)!;
  const setup = find('setup');
  const stage = find('stage');
  const field = find<HTMLTextAreaElement>('names');
  const count = find('count');
  const warning = find('warning');
  const preview = find('preview');
  const box = find('box');
  const result = find('result');
  const back = find<HTMLButtonElement>('back');
  const sound = find<HTMLButtonElement>('sound');
  const row = find('battles');
  const battles = [...row.querySelectorAll<HTMLButtonElement>('[data-battle-url]')];
  const lang = document.documentElement.lang || 'en';
  let chosen = battles[0]!;
  let frame: HTMLIFrameElement | undefined;
  let demo: HTMLIFrameElement | undefined;
  let fighting: string[] = [];
  let muted = false;

  const frameFor = (parent: HTMLElement, url: string): HTMLIFrameElement => {
    const created = document.createElement('iframe');
    created.title = '';
    created.allow = 'autoplay';
    created.src = url;
    parent.append(created);
    return created;
  };

  /** The chosen battle, playing by itself and silent, beside the form. With reduced motion its picture stays. */
  const showPreview = (): void => {
    demo?.remove();
    demo = undefined;
    preview.querySelector('img')!.src = chosen.querySelector('img')!.src;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    demo = frameFor(preview, `${chosen.dataset.battleUrl}?demo=24&lang=${lang}&volume=0`);
    demo.tabIndex = -1;
  };

  const choose = (battle: HTMLButtonElement): void => {
    if (battle === chosen) return;
    chosen.setAttribute('aria-pressed', 'false');
    chosen = battle;
    chosen.setAttribute('aria-pressed', 'true');
    showPreview();
  };
  for (const battle of battles) battle.addEventListener('click', () => choose(battle));
  const step = (by: number) => (): void => {
    const next = battles[(battles.indexOf(chosen) + by + battles.length) % battles.length]!;
    choose(next);
    row.scrollTo({ left: next.offsetLeft - (row.clientWidth - next.offsetWidth) / 2 });
  };
  find('previous').addEventListener('click', step(-1));
  find('next').addEventListener('click', step(1));

  const countNames = (): void => {
    const total = parseNames(field.value).length;
    count.textContent = total === 1 ? count.dataset.one! : count.dataset.many!.replace('{count}', String(total));
    if (total > 1) warning.hidden = true;
  };
  field.addEventListener('input', countNames);
  countNames();

  const leave = (): void => {
    frame?.remove();
    frame = undefined;
    stage.hidden = true;
    result.hidden = true;
    setup.hidden = false;
    showPreview();
  };

  find('fight').addEventListener('click', () => {
    fighting = parseNames(field.value);
    warning.hidden = fighting.length > 1;
    if (fighting.length < 2) {
      field.focus();
      return;
    }
    demo?.remove();
    demo = undefined;
    setup.hidden = true;
    stage.hidden = false;
    back.textContent = back.dataset.back!;
    frame = frameFor(box, chosen.dataset.battleUrl!);
    stage.scrollIntoView({ block: 'start' });
  });
  back.addEventListener('click', leave);
  sound.addEventListener('click', () => {
    muted = !muted;
    sound.textContent = muted ? sound.dataset.on! : sound.dataset.off!;
    // Only the volume: a message without a phase changes nothing else.
    frame?.contentWindow?.postMessage({ type: 'RUNGE_BATTLE', v: 1, volume: muted ? 0 : 60 }, window.location.origin);
  });

  window.addEventListener('message', (event: MessageEvent<{ type?: string }>) => {
    if (!frame || event.source !== frame.contentWindow) return;
    if (event.data?.type === 'RUNGE_BATTLE_READY') {
      const message = fightMessage(fighting, lang, muted ? 0 : 60);
      // The winner of this fight, said below it once the battle shows it.
      result.querySelector('[data-winner]')!.textContent = result.dataset.won!.replace('{name}', message.players[0]!.name);
      frame.contentWindow?.postMessage(message, window.location.origin);
    } else if (event.data?.type === 'RUNGE_BATTLE_WON') {
      result.hidden = false;
      // The invitation is below the battle: it is brought into view with the winner.
      result.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      back.textContent = back.dataset.again!;
    }
  });

  showPreview();
}

if (typeof document !== 'undefined') {
  const root = document.querySelector<HTMLElement>('[data-picker]');
  if (root) {
    setUpPicker(root);
    setUpDownloads(LATEST_RELEASE_API_URL, MICROSOFT_STORE_URL);
  }
}
