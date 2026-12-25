import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { Battle, GiveawayLanguage } from '@runge-bot/contracts/giveaway';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';

const KEY_STEPS: Record<string, number> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };

/** The battles in one row, however many there are: the arrows choose the one before or after, and the row follows the chosen one. */
export const BattlePicker = ({ battles, chosen, language, onChoose }: {
  battles: Battle[];
  chosen: string;
  language: GiveawayLanguage;
  onChoose: (id: string) => void;
}) => {
  const { t } = useTranslation();
  const row = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
  /** Whether there are battles out of sight on each side, which the row fades into. */
  const [hidden, setHidden] = useState({ before: false, after: false });

  const measure = () => {
    if (!row.current) return;
    const { scrollLeft, clientWidth, scrollWidth } = row.current;
    setHidden({ before: scrollLeft > 4, after: scrollLeft + clientWidth < scrollWidth - 4 });
  };
  useEffect(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(row.current!);
    return () => observer.disconnect();
  }, []);
  // The chosen one goes to the middle: at once when the page opens, then moving (unless the person asked for less motion).
  useEffect(() => {
    const button = row.current?.querySelector<HTMLElement>('[aria-checked="true"]');
    if (!row.current || !button) return;
    row.current.scrollTo({ left: button.offsetLeft - (row.current.clientWidth - button.offsetWidth) / 2, behavior: placed.current ? 'auto' : 'instant' });
    placed.current = true;
  }, [chosen]);

  /** After the last one comes the first. */
  const move = (step: number): string => {
    const index = battles.findIndex(({ id }) => id === chosen);
    const { id } = battles[(index + step + battles.length) % battles.length]!;
    onChoose(id);
    return id;
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = KEY_STEPS[event.key];
    if (!step) return;
    event.preventDefault();
    const id = move(step);
    row.current?.querySelector<HTMLElement>(`[data-battle="${id}"]`)?.focus({ preventScroll: true });
  };

  return (
    <div data-first-create="giveaways-battle" className="flex items-center gap-1.5">
      <Button variant="ghost" size="iconSm" aria-label={t('giveaways.previousBattle')} onClick={() => move(-1)}><ChevronLeft aria-hidden /></Button>
      <div ref={row} role="radiogroup" aria-label={t('giveaways.battle')} onScroll={measure}
        className="relative flex min-w-0 flex-1 gap-2.5 overflow-x-auto [scrollbar-width:none] motion-safe:scroll-smooth"
        style={{ maskImage: `linear-gradient(to right, ${hidden.before ? 'transparent, #000 32px' : '#000'}, ${hidden.after ? '#000 calc(100% - 32px), transparent' : '#000'})` }}>
        {battles.map(({ id, name, fighters, thumbnail }) => (
          <button key={id} type="button" role="radio" data-battle={id} aria-checked={chosen === id} tabIndex={chosen === id ? 0 : -1} onClick={() => onChoose(id)} onKeyDown={onKeyDown}
            className={cn(
              'w-32 shrink-0 cursor-pointer overflow-hidden rounded-xl border-2 bg-transparent p-0 text-left transition-colors focus-visible:-outline-offset-2',
              chosen === id ? 'border-accent' : 'border-transparent opacity-75 hover:opacity-100',
            )}>
            <img className="block aspect-video w-full object-cover" src={thumbnail} alt="" referrerPolicy="no-referrer" />
            <span className="flex flex-col px-2 py-1.5">
              <span className="truncate text-sm font-semibold text-fg">{name[language]}</span>
              <span className="truncate text-xs text-fg-muted">{fighters[language]}</span>
            </span>
          </button>
        ))}
      </div>
      <Button variant="ghost" size="iconSm" aria-label={t('giveaways.nextBattle')} onClick={() => move(1)}><ChevronRight aria-hidden /></Button>
    </div>
  );
};
