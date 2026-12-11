/** The stars drift as the page scrolls, each layer at its own depth (components/Sky.astro). Still with reduced motion. */

const sky = document.querySelector<HTMLElement>('[data-sky]');
const tile = Number(sky?.dataset.tile);
const layers = [...(sky?.querySelectorAll<HTMLElement>('[data-depth]') ?? [])].map((element) => ({
  element,
  depth: Number(element.dataset.depth),
}));

if (sky && tile > 0 && layers.length && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  let frame = 0;
  const drift = (): void => {
    frame = 0;
    for (const { element, depth } of layers) {
      // Each layer holds its tile twice: looping by one tile never shows an edge.
      element.style.transform = `translate3d(0, ${-((scrollY * depth) % tile)}px, 0)`;
    }
  };
  addEventListener('scroll', () => {
    if (!frame) frame = requestAnimationFrame(drift);
  }, { passive: true });
  drift();
}
