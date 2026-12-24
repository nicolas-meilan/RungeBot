import {
  AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignStartHorizontal, AlignStartVertical,
} from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Input } from '../../ui/form';
import { alignLayout, MIN_BOX, setLayoutField, type Layout } from './overlayModel';

const ALIGN_ICONS = {
  horizontal: { start: AlignStartVertical, center: AlignCenterVertical, end: AlignEndVertical },
  vertical: { start: AlignStartHorizontal, center: AlignCenterHorizontal, end: AlignEndHorizontal },
} as const;

/**
 * A number that keeps its typed text while editing (so 9 is not replaced before 900); blur or Enter shows the fitted value.
 * Its short name (X, Y, W, H) sits inside it, and the full one is its tooltip.
 */
const LayoutNumber = ({ id, label, prefix, ariaLabel, value, min, max, onCommit }: {
  id: string; label: string; prefix: string; ariaLabel: string; value: number; min: number; max: number; onCommit: (value: number) => void;
}) => {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <div className="relative w-24 shrink-0" title={label}>
      <span aria-hidden className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-xs font-semibold text-fg-muted">{prefix}</span>
      <Input id={id} aria-label={ariaLabel} type="number" min={min} max={max} step={1}
        className="w-full pr-2 pl-8" value={typed ?? String(value)}
        onChange={(event) => {
          const text = event.target.value;
          setTyped(text);
          const number = Number(text);
          if (text.trim() !== '' && Number.isInteger(number)) onCommit(number);
        }}
        onBlur={() => setTyped(null)}
        onKeyDown={(event) => { if (event.key === 'Enter') setTyped(null); }} />
    </div>
  );
};

/** The position and size of a box of the canvas as numbers, and the buttons that align it. */
export const LayoutFields = ({ id, name, layout, width, height, minSize = MIN_BOX, onChange }: {
  id: string; name: string; layout: Layout; width: number; height: number; minSize?: number; onChange: (layout: Layout) => void;
}) => {
  const { t } = useTranslation();
  const limits = { x: [0, width - layout.width], y: [0, height - layout.height], width: [minSize, width], height: [minSize, height] } as const;
  return (
    <div className="flex flex-wrap items-end gap-3" aria-label={t('overlay.positionSize', { name })}>
      <div className="flex flex-wrap items-end gap-2">
        {(['x', 'y', 'width', 'height'] as const).map((key) => (
          <LayoutNumber key={key} id={`${id}-${key}`} label={t(`overlay.layout.${key}`)} prefix={t(`overlay.layout.short.${key}`)} ariaLabel={`${name} ${t(`overlay.layout.${key}`)}`}
            value={layout[key]} min={limits[key][0]} max={limits[key][1]} onCommit={(value) => onChange(setLayoutField(layout, key, value, width, height, minSize))} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {(['horizontal', 'vertical'] as const).map((axis) => (
          <div key={axis} role="group" aria-label={t(`overlay.layout.${axis}Alignment`, { name })} className="flex h-10 items-center gap-1 rounded-lg border border-line bg-bg px-1">
            {(['start', 'center', 'end'] as const).map((place) => {
              const Icon = ALIGN_ICONS[axis][place];
              const label = t(`overlay.layout.${axis}.${place}`);
              return (
                <button key={place} type="button" aria-label={label} title={label} onClick={() => onChange(alignLayout(layout, axis, place, width, height))}
                  className="grid size-8 place-items-center rounded-md text-fg-muted transition-colors hover:bg-active hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40">
                  <Icon className="size-4" aria-hidden />
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
};
