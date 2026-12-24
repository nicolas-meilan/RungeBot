import { Volume2, VolumeX } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from './Button';
import { cn } from './cn';
import { Field } from './form';

const rangeClass = [
  'h-3 w-full cursor-pointer appearance-none rounded-full focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/30',
  '[&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-accent',
  '[&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-accent',
].join(' ');

/** A volume from 0 to 100 with a mute button beside it: muting sets 0, and unmuting brings back the last volume above 0 (100 if there was none). `inline`: in one line, without its label written. */
export const Volume = ({ id, label, value, inline = false, onChange }: { id: string; label: string; value: number; inline?: boolean; onChange: (value: number) => void }) => {
  const { t } = useTranslation();
  const [restore, setRestore] = useState(value > 0 ? value : 100);
  const muted = value === 0;
  const change = (next: number) => {
    if (next > 0) setRestore(next);
    onChange(next);
  };
  const mute = (
    <Button
      size="iconSm" variant="ghost" aria-pressed={muted} aria-label={t(muted ? 'overlay.unmute' : 'overlay.mute')} title={t(muted ? 'overlay.unmute' : 'overlay.mute')}
      className={cn(muted && 'text-warn')} onClick={() => onChange(muted ? restore : 0)}
    >
      {muted ? <VolumeX aria-hidden /> : <Volume2 aria-hidden />}
    </Button>
  );
  const range = (
    <input id={id} aria-label={label} type="range" min={0} max={100} step={1} value={value} onChange={(event) => change(Number(event.target.value))} className={rangeClass}
      style={{ background: `linear-gradient(90deg, var(--color-accent) ${value}%, var(--color-line-strong) ${value}%)` }} />
  );
  if (inline) return <div className="flex items-center gap-2">{mute}{range}<span aria-hidden className="w-10 shrink-0 text-xs text-fg-muted tabular-nums">{value}%</span></div>;
  return (
    <Field label={label} htmlFor={id} className="max-w-sm">
      <div className="flex items-center gap-2">
        {range}
        {mute}
      </div>
    </Field>
  );
};
