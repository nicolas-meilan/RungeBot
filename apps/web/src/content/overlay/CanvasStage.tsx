import { useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../ui/cn';
import { MIN_BOX, moveLayout, resizeLayout, type Layout } from './overlayModel';

type Interaction = { key: string; mode: 'move' | 'resize'; startX: number; startY: number; layout: Layout };

/** A box of the canvas: what it shows, and how it looks. */
export interface StageBox {
  key: string;
  name: string;
  layout: Layout;
  content?: ReactNode;
  look?: 'selected' | 'highlighted';
  /** Only shows where something else is: it does not move. */
  fixed?: boolean;
}

// Low enough to leave the selected element's settings in view under it.
const CANVAS_MAX_HEIGHT = 'min(45dvh, 520px)';

/** As wide as its place, but never taller than the view: any resolution fits whole, without scroll. */
export const fittedCanvasStyle = (width: number, height: number, maxHeight = CANVAS_MAX_HEIGHT) => ({
  aspectRatio: `${Math.max(1, width)} / ${Math.max(1, height)}`,
  width: `min(100%, calc(${maxHeight} * ${Math.max(1, width)} / ${Math.max(1, height)}))`,
});

/** The canvas of the overlay scaled to fit, where the boxes move and resize. */
export const CanvasStage = ({ width, height, boxes, empty, minSize = MIN_BOX, maxHeight, onSelect, onLayoutChange, onLayoutEnd }: {
  width: number;
  height: number;
  /** From back to front. */
  boxes: StageBox[];
  /** What it says without boxes. */
  empty?: string;
  minSize?: number;
  /** As CSS writes it; by default it leaves room for the settings of an element. */
  maxHeight?: string;
  onSelect?: (key: string) => void;
  onLayoutChange: (key: string, layout: Layout) => void;
  /** The box was dropped: the last change was where it stays. */
  onLayoutEnd?: () => void;
}) => {
  const { t } = useTranslation();
  const canvas = useRef<HTMLDivElement>(null);
  const interaction = useRef<Interaction | undefined>(undefined);

  const begin = (event: ReactPointerEvent<HTMLElement>, { key, layout }: StageBox, mode: Interaction['mode']) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    interaction.current = { key, mode, startX: event.clientX, startY: event.clientY, layout };
  };
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = interaction.current;
    const bounds = canvas.current?.getBoundingClientRect();
    if (!current || !bounds || bounds.width === 0 || bounds.height === 0) return;
    const dx = (event.clientX - current.startX) * (width / bounds.width);
    const dy = (event.clientY - current.startY) * (height / bounds.height);
    onLayoutChange(current.key, current.mode === 'move'
      ? moveLayout(current.layout, dx, dy, width, height)
      : resizeLayout(current.layout, dx, dy, width, height, minSize));
  };
  const end = () => {
    if (!interaction.current) return;
    interaction.current = undefined;
    onLayoutEnd?.();
  };

  return (
    <div ref={canvas} data-overlay-canvas className="relative shrink-0 touch-none overflow-hidden rounded-xl border border-line-strong bg-[#11141c]" style={fittedCanvasStyle(width, height, maxHeight)} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      {boxes.map((box, index) => {
        const { key, name, layout, content, look, fixed } = box;
        const style = { left: `${layout.x / width * 100}%`, top: `${layout.y / height * 100}%`, width: `${layout.width / width * 100}%`, height: `${layout.height / height * 100}%`, zIndex: index + 1 };
        if (fixed) {
          return <div key={key} aria-hidden className="pointer-events-none absolute overflow-hidden rounded-md border border-dashed border-white/30 bg-white/5 p-1 text-[10px] text-white/50" style={style}>{name}</div>;
        }
        return (
          <div
            key={key} aria-label={name}
            className={cn('absolute cursor-move touch-none overflow-hidden rounded-md border shadow-lg', look === 'selected' ? 'border-accent ring-2 ring-accent/50' : look === 'highlighted' ? 'border-white ring-2 ring-white/60' : 'border-white/70')}
            style={style}
            onPointerDown={(event) => {
              if ((event.target as HTMLElement).closest('button')) return;
              onSelect?.(key);
              begin(event, box, 'move');
            }}
          >
            {content}
            <button
              type="button" aria-label={t('overlay.resizeElement', { name })}
              onPointerDown={(event) => { event.stopPropagation(); begin(event, box, 'resize'); }}
              className="absolute right-0 bottom-0 size-4 cursor-nwse-resize border-t-2 border-l-2 border-white bg-accent"
            />
          </div>
        );
      })}
      {boxes.length === 0 && empty && <p className="absolute inset-0 m-auto flex items-center justify-center text-center text-xs text-white/60">{empty}</p>}
    </div>
  );
};
