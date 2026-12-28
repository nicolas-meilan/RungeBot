/** The home's motion, its download buttons, and its copy button. Without JS the page shows everything, still. */

import { LATEST_RELEASE_API_URL, MICROSOFT_STORE_URL } from '../links';
import { setUpDownloads } from './download';

const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Sections fade in as they scroll into view. */
function revealOnScroll(): void {
  const elements = document.querySelectorAll('.reveal');
  if (!('IntersectionObserver' in window)) {
    elements.forEach((element) => element.classList.add('in'));
    return;
  }
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('in');
      observer.unobserve(entry.target);
    }
  }, { threshold: 0.12 });
  elements.forEach((element) => observer.observe(element));
}

/** The hero's AI window shows its lines one by one, then starts again. */
function playChat(): void {
  const box = document.querySelector<HTMLElement>('[data-chat]');
  if (!box || reducedMotion()) return;
  const messages = [...box.children];
  let shown = 0;
  box.classList.add('playing');
  const next = (): void => {
    if (shown === messages.length) {
      messages.forEach((message) => message.classList.remove('shown'));
      shown = 0;
      setTimeout(next, 600);
      return;
    }
    messages[shown++].classList.add('shown');
    setTimeout(next, shown === messages.length ? 3500 : 1300);
  };
  next();
}

/** Longest an alert may take before the next one starts anyway (the page says when it is done). */
const ALERT_FALLBACK_MS = 9000;

/**
 * The real alert page (apps/alerts/alert, the one the panel's base alerts use), silent, in each `[data-live-alert]` box: it
 * starts when the box scrolls into view and plays once per name, the next when the page posts RUNGE_PAGE_DONE. A hidden
 * tab drops the frame; with reduced motion it plays once.
 */
function playLiveAlerts(): void {
  document.querySelectorAll<HTMLElement>('[data-live-alert]').forEach((box) => {
    const names = box.dataset.names?.split(',') ?? [];
    const text = box.dataset.text ?? '';
    if (!names.length || !text) return;
    let index = 0;
    let started = false;
    let frame: HTMLIFrameElement | undefined;
    let fallback: number | undefined;
    const stop = (): void => {
      window.clearTimeout(fallback);
      frame?.remove();
      frame = undefined;
    };
    const show = (): void => {
      window.clearTimeout(fallback);
      if (document.hidden) return stop();
      // index.html by name: the dev server does not serve a folder's index from public/.
      const url = new URL(`${import.meta.env.BASE_URL.replace(/\/?$/, '/')}alert/index.html`, location.href);
      url.searchParams.set('text', text.replace('{DATA.user_name}', names[index % names.length]!));
      url.searchParams.set('vol', '0');
      url.searchParams.set('dur', '4');
      index += 1;
      if (!frame) {
        frame = document.createElement('iframe');
        frame.title = '';
        frame.tabIndex = -1;
        box.append(frame);
      }
      frame.src = url.toString();
      if (!reducedMotion()) fallback = window.setTimeout(show, ALERT_FALLBACK_MS);
    };
    window.addEventListener('message', (event: MessageEvent<{ type?: string }>) => {
      if (!frame || event.source !== frame.contentWindow || event.data?.type !== 'RUNGE_PAGE_DONE' || reducedMotion()) return;
      show();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) stop();
      else if (started && !frame) show();
    });
    const start = (): void => {
      if (started) return;
      started = true;
      show();
    };
    if (!('IntersectionObserver' in window)) return start();
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      start();
    });
    observer.observe(box);
  });
}

/**
 * The real battle page (apps/giveaways, the one the overlay and the panel's preview open), silent and with made-up people, in
 * each `[data-battle]` box: it loads when half of the box is in sight and goes away when it leaves, so it never costs anything
 * to who does not look at it. Until then, with reduced motion, and to who saves data, its picture stays.
 */
function playBattles(): void {
  const { connection } = navigator as Navigator & { connection?: { saveData?: boolean } };
  if (!('IntersectionObserver' in window) || reducedMotion() || connection?.saveData) return;
  document.querySelectorAll<HTMLElement>('[data-battle]').forEach((box) => {
    let frame: HTMLIFrameElement | undefined;
    new IntersectionObserver(([entry]) => {
      if (entry!.intersectionRatio >= 0.5 && !frame) {
        frame = document.createElement('iframe');
        frame.title = '';
        frame.tabIndex = -1;
        frame.src = box.dataset.battle!;
        box.querySelector('img')!.after(frame);
      } else if (!entry!.isIntersecting) {
        frame?.remove();
        frame = undefined;
      }
    }, { threshold: [0, 0.5] }).observe(box);
  });
}

/** The bot name example: the same chat, answered by another linked account every few seconds. */
function rotateBotName(): void {
  const box = document.querySelector<HTMLElement>('[data-bot-names]');
  const names = box?.dataset.botNames?.split(',') ?? [];
  if (!box || names.length < 2) return;
  let index = 0;
  setInterval(() => {
    if (reducedMotion() || document.hidden) return;
    index = (index + 1) % names.length;
    const name = names[index]!;
    box.querySelectorAll('[data-bot-name]').forEach((node) => { node.textContent = name; });
    box.querySelectorAll('[data-bot-initial]').forEach((node) => { node.textContent = name.charAt(0).toUpperCase(); });
    box.classList.remove('live');
    void box.offsetWidth;
    box.classList.add('live');
  }, 3200);
}

interface RequestedSong { title: string; by: string; art: string }

/** Between one song of the Music example and the next, and between a request and the bot's answer. */
const SONG_MS = 5000;
const ANSWER_MS = 1100;

/** The Music example: the chat asks for a song, the first one waiting plays, and the new one waits. Then it starts again. */
function playMusic(): void {
  const box = document.querySelector<HTMLElement>('[data-music]');
  if (!box || reducedMotion()) return;
  const find = (selector: string): HTMLElement => box.querySelector<HTMLElement>(selector)!;
  const requests = JSON.parse(box.dataset.music!) as RequestedSong[];
  const requestedBy = (name: string): string => box.dataset.requestedBy!.replace('{name}', name);
  const queue = find('[data-queue]');
  const ask = find('[data-ask]');
  const reply = find('[data-reply]');
  const title = find('[data-title]');
  const detail = find('[data-detail]');
  const art = find('[data-art]');
  const fromPlaylist = find('.on');
  const first = { title: title.textContent ?? '', detail: detail.textContent ?? '', art: art.className };
  const size = queue.children.length;
  const pop = (element: HTMLElement): void => {
    element.classList.remove('new', 'waiting');
    void element.offsetWidth;
    element.classList.add('new');
  };
  const show = (song: { title: string; detail: string; art: string }): void => {
    title.textContent = song.title;
    detail.textContent = song.detail;
    art.className = song.art;
    fromPlaylist.classList.toggle('on', song === first);
  };
  let played = 0;
  const next = (): void => {
    if (document.hidden) return;
    // After every request, the same ones wait again: the playlist's song is back.
    if (played === requests.length) {
      played = 0;
      show(first);
      return;
    }
    const song = requests[played]!;
    const asked = requests[(played + size) % requests.length]!;
    played += 1;
    reply.classList.add('waiting');
    ask.querySelector('b')!.textContent = asked.by;
    pop(ask);
    setTimeout(() => {
      show({ title: song.title, detail: requestedBy(song.by), art: `art art-${song.art}` });
      const row = queue.lastElementChild!.cloneNode(true) as HTMLElement;
      row.querySelector('.song b')!.textContent = asked.title;
      row.querySelector('.song span')!.textContent = requestedBy(asked.by);
      queue.firstElementChild!.remove();
      queue.append(row);
      [...queue.children].forEach((item, index) => { item.querySelector('.tile')!.textContent = String(index + 1); });
      pop(row);
      reply.querySelector('span')!.textContent = `@${asked.by} "${asked.title}" was added at position ${size}.`;
      pop(reply);
    }, ANSWER_MS);
  };
  setInterval(next, SONG_MS);
}

/** Copy buttons (the Mercado Pago alias): shown only where the clipboard works. */
function setUpCopyButtons(): void {
  if (!navigator.clipboard) return;
  document.querySelectorAll<HTMLButtonElement>('[data-copy]').forEach((button) => {
    const label = button.textContent;
    button.hidden = false;
    button.addEventListener('click', () => {
      navigator.clipboard.writeText(button.dataset.copy ?? '').then(() => {
        button.textContent = button.dataset.copied ?? label;
        setTimeout(() => { button.textContent = label; }, 1500);
      }, () => { /* the browser refused: the alias stays visible to copy by hand */ });
    });
  });
}

/** A link to a question (the SmartScreen one under the download buttons) opens it. */
function openQuestionFromHash(): void {
  const open = (): void => {
    const target = location.hash.length > 1 ? document.getElementById(decodeURIComponent(location.hash.slice(1))) : null;
    if (target instanceof HTMLDetailsElement) target.open = true;
  };
  open();
  addEventListener('hashchange', open);
}

revealOnScroll();
playChat();
playLiveAlerts();
// After the page: the battle at the top must not slow down its texts.
if (document.readyState === 'complete') playBattles();
else addEventListener('load', playBattles, { once: true });
rotateBotName();
playMusic();
setUpCopyButtons();
openQuestionFromHash();
setUpDownloads(LATEST_RELEASE_API_URL, MICROSOFT_STORE_URL);
