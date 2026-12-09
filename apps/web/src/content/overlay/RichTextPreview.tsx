import { useLayoutEffect, useRef } from 'react';
import { renderRichText, type RichTextLine, type TextStyle } from '@runge-bot/contracts/overlayText';

/**
 * A text element as the overlay draws it (the same renderRichText), in a box of the panel's canvas:
 * `canvasWidth` is the overlay's width in pixels, so sizes shrink with the canvas. Variables show by name.
 */
export const RichTextPreview = ({ lines, style, canvasWidth, placeholder }: {
  lines: RichTextLine[];
  style: TextStyle;
  canvasWidth: number;
  placeholder: string;
}) => {
  const node = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = node.current;
    if (!element) return undefined;
    const draw = () => {
      // The box is drawn inside the canvas, scaled: its width in the page over the canvas' width.
      const canvas = element.closest<HTMLElement>('[data-overlay-canvas]');
      const scale = canvas?.clientWidth ? canvas.clientWidth / canvasWidth : 0.5;
      renderRichText(element, lines.length ? lines : [[{ text: placeholder }]], style, (name) => `{${name}}`, scale);
    };
    draw();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(draw);
    observer.observe(element);
    return () => observer.disconnect();
  }, [lines, style, canvasWidth, placeholder]);
  return <div ref={node} className="grid size-full place-items-center overflow-hidden" />;
};
