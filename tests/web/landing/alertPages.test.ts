import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ALERT_SOUNDS } from '../../../apps/web/src/content/overlay/baseAlerts';

const read = (file: string) => readFileSync(path.resolve(process.cwd(), file), 'utf8').replace(/\r\n/g, '\n');
const htmlOf = (page: string) => read(`apps/alerts/${page}/index.html`);

/** A node of the page's Web Audio graph: it connects to others, and its parameters can be set. */
const audioNode = () => {
  const parameter = () => ({
    value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn(),
  });
  return {
    gain: parameter(), frequency: parameter(), threshold: parameter(), ratio: parameter(), delayTime: parameter(),
    connect: <T,>(target: T): T => target, start: vi.fn(), stop: vi.fn(), getChannelData: () => new Float32Array(10),
  };
};
type AudioNodeMock = ReturnType<typeof audioNode>;

const contexts: MockAudioContext[] = [];
class MockAudioContext {
  currentTime = 0;
  sampleRate = 100;
  destination = {};
  /** In the order the page makes them: the first one is the output, with the volume. */
  gains: AudioNodeMock[] = [];
  constructor() { contexts.push(this); }
  resume = async () => undefined;
  createGain = () => {
    const node = audioNode();
    this.gains.push(node);
    return node;
  };
  createDynamicsCompressor = audioNode;
  createDelay = audioNode;
  createBiquadFilter = audioNode;
  createOscillator = audioNode;
  createBuffer = audioNode;
  createBufferSource = audioNode;
}

const posted = vi.fn();

/** Runs the page as the browser does, at that query string, inside the overlay's frame. */
const open = (page: string, query: string) => {
  const html = htmlOf(page);
  window.history.replaceState({}, '', `/${page}/${query}`);
  document.body.innerHTML = /<body>([\s\S]*?)<script>/.exec(html)![1]!;
  new Function(/<script>([\s\S]*?)<\/script>/.exec(html)![1]!)();
};
const messageText = () => document.querySelector('.message')?.textContent?.trim();
const sparks = () => new Set([...document.querySelectorAll('.spark')].map((spark) => spark.textContent));
const volume = () => contexts[0]!.gains[0]!.gain.value;

beforeEach(() => {
  vi.useFakeTimers();
  contexts.length = 0;
  posted.mockClear();
  vi.stubGlobal('AudioContext', MockAudioContext);
  vi.stubGlobal('parent', { postMessage: posted });
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  window.history.replaceState({}, '', '/');
});

describe.each(['alert', 'clipviewer'])('%s message', (page) => {
  it('never leaves the frame when it comes in or goes', () => {
    const css = htmlOf(page);
    const width = Number(/\.banner \{[^}]*max-width: ([\d.]+)rem/.exec(css)![1]);
    /** The widest it gets: its keyframes' biggest width, or past its ends when its easing overshoots them. */
    const widest = (rule: RegExp) => {
      const [, name, easing] = rule.exec(css)!;
      const frames = new RegExp(`@keyframes ${name} \\{(.*)\\}`).exec(css)![1]!;
      // "none" is the full size; scale(x, y) is x wide.
      const scales = [...frames.matchAll(/transform: (none|[^;]*?scale\(([\d.]+))/g)].map(([, none, scale]) => (none === 'none' ? 1 : Number(scale)));
      const bezier = /cubic-bezier\(([^)]*)\)/.exec(easing!);
      if (!bezier) return Math.max(...scales);
      const [, y1, , y2] = bezier[1]!.split(',').map(Number);
      const progress = Array.from({ length: 101 }, (_, step) => {
        const t = step / 100;
        return 3 * (1 - t) ** 2 * t * y1! + 3 * (1 - t) * t ** 2 * y2! + t ** 3;
      });
      const [from, to] = [scales[0]!, scales.at(-1)!];
      return Math.max(...progress.map((value) => from + (to - from) * value));
    };
    const pulse = Number(/@keyframes pulse \{.*scale\(([\d.]+)\)/.exec(css)![1]);
    for (const rule of [/\n {4}\.banner-in \{ animation: ([\w-]+) [\d.]+s ([^;]+);/, /\.leaving \.banner-in \{ animation: ([\w-]+) [\d.]+s ([^;]+);/]) {
      // The scene is 100rem wide, and the message also pulses inside its banner.
      expect(width * widest(rule) * pulse).toBeLessThan(99);
    }
  });
});

describe('message alert page', () => {
  it('shows the message, plays the tune, and tells the overlay when it ends, before its duration', () => {
    open('alert', '?text=Thanks%20Luna%20%26%20friends!&sound=party&vol=0.5&dur=8');
    expect(messageText()).toBe('Thanks Luna & friends!');
    expect(sparks()).toContain('★');
    expect(contexts).toHaveLength(1);
    expect(volume()).toBeCloseTo(0.475);

    vi.advanceTimersByTime(6400);
    expect(document.querySelector('.leaving')).toBeNull();
    vi.advanceTimersByTime(1500);
    expect(document.querySelector('.scene')).toBeNull();
    expect(posted).toHaveBeenCalledExactlyOnceWith({ type: 'RUNGE_PAGE_DONE' }, '*');
  });

  it('uses the arcade tune, a low volume, and 8 seconds by default, also for values it does not know', () => {
    for (const query of ['?text=Hi', '?text=Hi&sound=nope&vol=loud&dur=long', '?text=Hi&sound=toString']) {
      contexts.length = 0;
      open('alert', query);
      expect(sparks()).toEqual(new Set(['◆', '✦']));
      expect(volume()).toBeCloseTo(0.19);
    }
  });

  it('plays every tune, keeps the volume in its limits, and mutes it with 0', () => {
    for (const sound of ALERT_SOUNDS) {
      contexts.length = 0;
      open('alert', `?text=Hi&sound=${sound}&vol=9`);
      expect(volume()).toBeCloseTo(0.95);
    }
    contexts.length = 0;
    open('alert', '?text=Hi&vol=0');
    expect(contexts).toHaveLength(0);
    expect(messageText()).toBe('Hi');
  });

  it('shows the message even when the browser gives no sound', () => {
    vi.stubGlobal('AudioContext', class { constructor() { throw new Error('No audio'); } });
    open('alert', '?text=Hi');
    expect(messageText()).toBe('Hi');
  });

  it('never reads the message as HTML, cuts it at 140 characters, and shows only the logo without one', () => {
    open('alert', `?text=${encodeURIComponent('<img src=x onerror=alert(1)>')}`);
    expect(document.querySelector('.message img')).toBeNull();
    open('alert', `?text=${encodeURIComponent('🎉'.repeat(200))}`);
    expect(messageText()).toBe('🎉'.repeat(140));
    open('alert', '');
    expect(document.querySelector('.banner')).toBeNull();
    expect(document.querySelector('.brand')).not.toBeNull();
  });

  it('drops the comma an empty name leaves', () => {
    open('alert', `?text=${encodeURIComponent('💎 ¡Gracias por los 500 bits, ! 🔥 ¡Hola, Luna!')}`);
    expect(messageText()).toBe('💎 ¡Gracias por los 500 bits! 🔥 ¡Hola, Luna!');
  });

  it('shows nothing for a gifted subscription, and lets the queue go on at once', () => {
    open('alert', '?text=Hi&gifted=true');
    expect(document.querySelector('.scene')).toBeNull();
    expect(contexts).toHaveLength(0);
    expect(posted).toHaveBeenCalledExactlyOnceWith({ type: 'RUNGE_PAGE_DONE' }, '*');
    for (const value of ['false', '']) {
      open('alert', `?text=Hi&gifted=${value}`);
      expect(messageText()).toBe('Hi');
    }
  });

  it('has the tunes the panel knows, and the guide and the README explain each tune and parameter', () => {
    const script = htmlOf('alert');
    expect([...script.matchAll(/^ {6}(\w+): \{ bpm:/gm)].map(([, name]) => name).sort()).toEqual([...ALERT_SOUNDS].sort());
    const parameters = new Set([...script.matchAll(/params\.get\('(\w+)'\)/g)].map(([, name]) => name!));
    expect(parameters).toEqual(new Set(['text', 'sound', 'vol', 'dur', 'gifted', 'lite']));
    // Only the panel's preview uses it: nothing to explain to anyone.
    parameters.delete('lite');

    const readme = read('README.md');
    const sections = [readme.slice(readme.indexOf('### Message alert'), readme.indexOf('## Export and import'))];
    for (const language of ['en', 'es']) {
      const guide = read(`apps/web/src/docs/pages.${language}.ts`);
      const from = guide.indexOf("id: 'alert'");
      sections.push(guide.slice(from, guide.indexOf('  recipes: {', from)));
    }
    for (const section of sections) {
      for (const name of [...parameters, ...ALERT_SOUNDS]) expect(section).toContain(`\`${name}\``);
    }
  });
});

describe('clip viewer page', () => {
  beforeEach(() => vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500 }))));

  it('takes the message from text, and still from the old texto', () => {
    open('clipviewer', '?channel=luna&text=Hello!');
    expect(messageText()).toBe('Hello!');
    open('clipviewer', '?canal=luna&texto=Hola!');
    expect(messageText()).toBe('Hola!');
  });

  it('shows nothing when the clip that was coming was not made', async () => {
    open('clipviewer', '?vol=0.0&clip=&fullwidth&dur=35');
    expect(document.querySelector<HTMLElement>('.scene')!.hidden).toBe(true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(document.querySelector('.scene')).toBeNull();
    expect(posted).toHaveBeenCalledExactlyOnceWith({ type: 'RUNGE_PAGE_DONE' }, '*');
  });

  it('tells the overlay when it ends, long before its duration when there is no clip', async () => {
    open('clipviewer', '?channel=luna&text=Hello!&dur=70');
    await vi.advanceTimersByTimeAsync(12_000);
    expect(document.querySelector('.scene')).toBeNull();
    expect(posted).toHaveBeenCalledExactlyOnceWith({ type: 'RUNGE_PAGE_DONE' }, '*');
  });
});
