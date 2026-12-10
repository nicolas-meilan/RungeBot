import { Check, SlidersHorizontal } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { OverlayCatalogItem, OverlayTriggerSourceType } from '@runge-bot/contracts/overlay';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { Card, CardHeader } from '../../ui/Card';
import { Checkbox, Field } from '../../ui/form';
import { Select } from '../../ui/Select';
import { FormSkeleton } from '../../ui/Skeleton';
import { cn } from '../../ui/cn';
import { SearchField } from '../searchFilter';
import { sourceOf, triggerLabel } from './overlayModel';

type Group = { id: string; label: string; items: OverlayCatalogItem[] };

const ACCENTS: Record<OverlayTriggerSourceType, { active: string; idle: string; text: string }> = {
  command: { active: 'border-l-accent bg-active ring-accent/25', idle: 'hover:bg-raised hover:border-l-accent', text: 'text-accent' },
  builtin: { active: 'border-l-accent bg-active ring-accent/25', idle: 'hover:bg-raised hover:border-l-accent', text: 'text-accent' },
  eventsub: { active: 'border-l-sky-400 bg-sky-400/10 ring-sky-400/25', idle: 'hover:bg-sky-400/10 hover:border-l-sky-400', text: 'text-sky-400' },
  powerup: { active: 'border-l-warn bg-warn-soft ring-warn/25', idle: 'hover:bg-warn-soft hover:border-l-warn', text: 'text-warn' },
};

/** Every trigger the channel can configure, grouped by where it comes from. */
export const TriggerList = ({ id, items, pending, selectedKey, onSelect }: {
  id: string;
  items: OverlayCatalogItem[] | undefined;
  pending: boolean;
  selectedKey: string;
  onSelect: (key: string) => void;
}) => {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | OverlayTriggerSourceType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'configured' | 'unconfigured'>('all');
  const [showSubcommands, setShowSubcommands] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilters = Number(sourceFilter !== 'all') + Number(statusFilter !== 'all') + Number(showSubcommands);

  const groups = useMemo((): Group[] => {
    const query = search.trim().toLowerCase();
    const visible = (items ?? []).filter((item) => {
      if (item.isSubcommand && !showSubcommands) return false;
      if (sourceFilter !== 'all' && sourceOf(item) !== sourceFilter) return false;
      if (statusFilter === 'configured' && !item.configured) return false;
      if (statusFilter === 'unconfigured' && item.configured) return false;
      return `${triggerLabel(item)} ${item.label} ${item.description ?? ''}`.toLowerCase().includes(query);
    });
    const of = (source: OverlayTriggerSourceType, subcommands = false) => visible.filter((item) => sourceOf(item) === source && !!item.isSubcommand === subcommands);
    return [
      { id: 'eventsub', label: t('overlay.twitchEvents'), items: of('eventsub') },
      { id: 'powerup', label: t('overlay.rewards'), items: of('powerup') },
      { id: 'command', label: t('overlay.commands'), items: of('command') },
      { id: 'subcommand', label: t('overlay.subcommands'), items: of('command', true) },
      { id: 'builtin', label: t('overlay.builtins'), items: of('builtin') },
    ].filter((group) => group.items.length > 0);
  }, [items, search, sourceFilter, statusFilter, showSubcommands, t]);

  const button = (item: OverlayCatalogItem) => {
    const active = item.key === selectedKey;
    const accent = ACCENTS[sourceOf(item)];
    const label = triggerLabel(item);
    return (
      <button
        key={item.key} type="button" aria-pressed={active} data-source={sourceOf(item)} data-trigger-key={item.key} data-subcommand={item.isSubcommand || undefined}
        onClick={() => onSelect(item.key)}
        className={cn(
          'flex min-h-10 w-full items-center gap-3 rounded-none border-b border-l-2 border-line px-3 py-2 text-left text-sm transition-colors',
          active ? `${accent.active} text-fg ring-1 ring-inset` : `border-l-transparent text-fg-soft ${accent.idle}`,
        )}
      >
        <span className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden">
          <span title={label} className={cn('min-w-0 truncate font-semibold whitespace-nowrap', accent.text)}>{label}</span>
          {item.isSubcommand && <Badge tone="neutral">{t('overlay.subcommand')}</Badge>}
        </span>
        {item.configured && <Badge tone="ok" className="shrink-0"><Check aria-hidden className="size-3" /></Badge>}
      </button>
    );
  };

  return (
    <Card aria-labelledby={`${id}-triggers-title`} className="min-h-0 min-w-0 flex-1 overflow-hidden">
      <CardHeader id={`${id}-triggers-title`} title={t('overlay.triggersTitle')} icon={<Check aria-hidden />} />
      <div className="flex items-end gap-2">
        <div className="min-w-0 flex-1">
          <SearchField id={`${id}-search`} label={t('overlay.search')} placeholder={t('overlay.searchPlaceholder')} value={search} onChange={setSearch} />
        </div>
        <Button
          variant="secondary" size="icon" className="relative size-10" aria-label={t('overlay.filter')} title={t('overlay.filter')}
          aria-expanded={filtersOpen} aria-controls={`${id}-trigger-filters`} onClick={() => setFiltersOpen((open) => !open)}
        >
          <SlidersHorizontal aria-hidden />
          {activeFilters > 0 && <span aria-hidden className="absolute -top-1.5 -right-1.5 grid size-5 place-items-center rounded-full bg-accent text-[11px] font-bold text-on-accent">{activeFilters}</span>}
        </Button>
      </div>
      {filtersOpen && <div id={`${id}-trigger-filters`} className="grid items-end gap-3 rounded-xl border border-line bg-bg/40 p-3">
        <Field label={t('overlay.sourceFilter')} htmlFor={`${id}-source-filter`}>
          <Select id={`${id}-source-filter`} value={sourceFilter} onValueChange={(value) => setSourceFilter(value as typeof sourceFilter)} options={[
            { value: 'all', label: t('overlay.filterSources.all') },
            { value: 'command', label: t('overlay.commands') },
            { value: 'builtin', label: t('overlay.builtins') },
            { value: 'eventsub', label: t('overlay.twitchEvents') },
            { value: 'powerup', label: t('overlay.rewards') },
          ]} />
        </Field>
        <Field label={t('overlay.triggerStatus')} htmlFor={`${id}-status-filter`}>
          <Select id={`${id}-status-filter`} value={statusFilter} onValueChange={(value) => setStatusFilter(value as typeof statusFilter)} options={[
            { value: 'all', label: t('overlay.filterStatuses.all') },
            { value: 'configured', label: t('overlay.filterStatuses.configured') },
            { value: 'unconfigured', label: t('overlay.filterStatuses.unconfigured') },
          ]} />
        </Field>
        <div className="flex min-h-10 items-center">
          <Checkbox checked={showSubcommands} onChange={(event) => setShowSubcommands(event.target.checked)}>{t('overlay.showSubcommands')}</Checkbox>
        </div>
      </div>}
      {pending && <FormSkeleton fields={4} />}
      {items && <div className="-mr-5 min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain pr-5 sm:-mr-6 sm:pr-6" data-testid="overlay-trigger-list">
        {groups.map((group) => (
          <section key={group.id} aria-label={group.label} className="flex flex-col">
            <h3 className="m-0 px-1 text-xs font-semibold tracking-wide text-fg-muted uppercase">{group.label}</h3>
            {group.items.map(button)}
          </section>
        ))}
      </div>}
      {items && groups.length === 0 && <p className="m-0 text-sm text-fg-muted">{t('overlay.noMatches')}</p>}
    </Card>
  );
};
