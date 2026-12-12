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

/** The hero chat writes its messages one by one, then starts again. */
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

/** The hero alert pops up again with another follower every few seconds. */
function rotateAlert(): void {
  const alert = document.querySelector<HTMLElement>('[data-alert]');
  const name = alert?.querySelector('[data-alert-name]');
  const names = alert?.dataset.names?.split(',') ?? [];
  if (!alert || !name || names.length < 2) return;
  let index = 0;
  setInterval(() => {
    if (reducedMotion() || document.hidden) return;
    index = (index + 1) % names.length;
    name.textContent = names[index];
    alert.classList.remove('live');
    void alert.offsetWidth;
    alert.classList.add('live');
  }, 4200);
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
rotateAlert();
rotateBotName();
setUpCopyButtons();
openQuestionFromHash();
setUpDownloads(LATEST_RELEASE_API_URL, MICROSOFT_STORE_URL);
