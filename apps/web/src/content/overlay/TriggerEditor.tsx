import { ArrowDown, ArrowUp, ChevronRight, Copy, Download, FileCode2, Image, MonitorPlay, MousePointerClick, Plus, Trash2, Type } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { OverlayAsset, OverlayCatalogItem, OverlayElementType } from '@runge-bot/contracts/overlay';
import { useCurrentChannel } from '../../channel/currentChannel';
import { GuideLinks } from '../../docs/EditorGuide';
import { Button } from '../../ui/Button';
import { Card, CardHeader } from '../../ui/Card';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { Checkbox, Input, Label } from '../../ui/form';
import { Switch } from '../../ui/Switch';
import { cn } from '../../ui/cn';
import { exportFileName, useExportArchive } from '../exportArchive';
import { channelPath } from '../resources';
import { ElementEditor } from './ElementEditor';
import {
  elementSummary, isCooldownValid, isElementReady, MAX_COOLDOWN_SECONDS, MAX_ELEMENTS, triggerLabel, type ElementDraft, type TriggerDraft,
} from './overlayModel';

const ICONS: Record<OverlayElementType, typeof Image> = { media: Image, html: FileCode2, iframe: MonitorPlay, text: Type };
const TYPES = ['media', 'text', 'html', 'iframe'] as const;

/** Where an element shows within the whole alert: its delay and duration as parts of the longest one. */
const timelineOf = (element: ElementDraft, elements: ElementDraft[]) => {
  const total = Math.max(1, ...elements.map((candidate) => candidate.delaySeconds + candidate.durationSeconds));
  return { left: `${element.delaySeconds / total * 100}%`, width: `${Math.max(2, element.durationSeconds / total * 100)}%` };
};

/** The guide before a trigger is chosen, laid out like the card it becomes: what an element can show beside how it works. */
const EmptySelection = () => {
  const { t } = useTranslation();
  const heading = 'm-0 px-1 text-xs font-semibold tracking-wide text-fg-muted uppercase';
  return (
    <div role="status" data-testid="overlay-empty-selection" className="flex flex-col">
      <div className="grid min-w-0 @2xl:grid-cols-[minmax(15rem,18rem)_minmax(0,1fr)]">
        <section aria-label={t('overlay.emptyGuide.typesTitle')} className="flex min-w-0 flex-col gap-3 border-line p-4 @max-2xl:border-b @2xl:border-r">
          <h3 className={heading}>{t('overlay.emptyGuide.typesTitle')}</h3>
          <ul className="m-0 flex list-none flex-col gap-3 p-0">
            {TYPES.map((type) => {
              const Icon = ICONS[type];
              return (
                <li key={type} className="flex min-w-0 items-start gap-3 px-1">
                  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent [&_svg]:size-4"><Icon aria-hidden /></span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-sm font-semibold text-fg">{t(`overlay.shortTypes.${type}`)}</span>
                    <span className="text-xs leading-relaxed text-fg-muted">{t(`overlay.emptyGuide.types.${type}`)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
        <section aria-label={t('overlay.emptyGuide.stepsTitle')} className="flex min-w-0 flex-col gap-3 p-4">
          <h3 className={heading}>{t('overlay.emptyGuide.stepsTitle')}</h3>
          <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
            {(['choose', 'add', 'place', 'obs'] as const).map((step, index) => (
              <li key={step} className="flex min-w-0 items-start gap-2.5 px-1 text-sm text-fg-soft">
                <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-semibold text-accent">{index + 1}</span>
                <span className="min-w-0 pt-0.5 leading-relaxed">{t(`overlay.emptyGuide.steps.${step}`, { source: t('overlay.sourceTitle') })}</span>
              </li>
            ))}
          </ol>
          <div className="mt-1 w-fit max-w-md rounded-lg border border-line bg-bg/40 px-3 py-2.5">
            <span className="block text-[11px] font-semibold tracking-wider text-fg-muted uppercase">{t('overlay.emptyGuide.exampleTitle')}</span>
            <code className="mt-0.5 block font-mono text-xs leading-relaxed [overflow-wrap:anywhere] text-fg-soft select-all">{t('overlay.emptySelectionExample')}</code>
          </div>
        </section>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-b-2xl border-t border-line px-5 py-3 sm:px-6">
        <GuideLinks page="overlay" section="elements" />
      </div>
    </div>
  );
};

/**
 * The elements of the selected trigger: their list (in the order they show, with where each falls in time) and ways to add
 * one of each type, beside the settings of the chosen one; the cooldown, Save, and Remove in a footer at the end of the card.
 */
export const TriggerEditor = ({
  id, item, draft, dirty, assets, assetUrl, width, height, editing, savePending, removePending,
  onEdit, onHover, onChange, onElementChange, onTypeChange, onAttach, onAdd, onDuplicate, onMove, onRemoveElement, onSave, onRemove,
}: {
  id: string;
  item: OverlayCatalogItem | undefined;
  draft: TriggerDraft | undefined;
  /** The draft differs from what is stored. */
  dirty: boolean;
  assets: OverlayAsset[];
  assetUrl: (asset: OverlayAsset) => string;
  width: number;
  height: number;
  editing: number | undefined;
  savePending: boolean;
  removePending: boolean;
  onEdit: (index: number | undefined) => void;
  /** The element under the pointer or the focus in the list, to point it out on the canvas. */
  onHover: (index: number | undefined) => void;
  onChange: (draft: TriggerDraft) => void;
  onElementChange: (index: number, changes: Partial<ElementDraft>) => void;
  onTypeChange: (index: number) => void;
  onAttach: (index: number, asset: OverlayAsset) => void;
  onAdd: (type: OverlayElementType) => void;
  onDuplicate: (index: number) => void;
  onMove: (index: number, offset: number) => void;
  onRemoveElement: (index: number) => void;
  onSave: () => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const exporter = useExportArchive();
  const label = item ? triggerLabel(item) : undefined;
  if (!item || !draft) {
    return (
      <Card data-testid="overlay-elements-editor" aria-labelledby={`${id}-editor-title`} className="@container gap-0 p-0 sm:p-0">
        <CardHeader
          id={`${id}-editor-title`} icon={<MonitorPlay aria-hidden />} className="border-b border-line px-5 pt-4 pb-4 sm:px-6"
          title={t('overlay.editorTitle')} description={t('overlay.emptySelectionHint')}
        />
        <EmptySelection />
      </Card>
    );
  }
  const selected = editing === undefined ? undefined : draft.elements[editing];
  const full = draft.elements.length >= MAX_ELEMENTS;
  return (
    <Card data-testid="overlay-elements-editor" aria-labelledby={`${id}-editor-title`} className="@container gap-0 p-0 sm:p-0">
      <CardHeader
        id={`${id}-editor-title`} icon={<MonitorPlay aria-hidden />} className="border-b border-line px-5 pt-4 pb-4 sm:px-6"
        title={label} description={t('overlay.actionsForTrigger', { event: label })}
        actions={<>
          {/* The stored alert, with its command and files when it has them: what the import reads. */}
          {item.configured && <Button
            variant="ghost" size="iconSm" aria-label={t('overlay.exportLabel', { event: label })} title={t('overlay.export')} disabled={exporter.pending}
            onClick={() => void exporter.download(channelPath(channel.id, 'export', 'overlay', item.key), exportFileName(`overlay-${item.aliases?.[0]?.replace(/^[^\p{L}\p{N}]+/u, '') ?? label ?? item.key}`))}
          ><Download aria-hidden /></Button>}
          <Switch id={`${id}-enabled`} checked={draft.enabled} onCheckedChange={(enabled) => onChange({ ...draft, enabled })} label={t('overlay.enabled')} />
        </>}
      />
      <div className="grid min-w-0 @2xl:grid-cols-[minmax(15rem,18rem)_minmax(0,1fr)]">
        <div data-testid="overlay-element-list" className="flex min-w-0 flex-col gap-2 border-line p-4 @max-2xl:border-b @2xl:border-r">
          {draft.elements.length === 0
            ? <p className="m-0 rounded-lg border border-dashed border-line-strong p-3 text-sm text-fg-muted">{t('overlay.noActions')}</p>
            : draft.elements.map((element, index) => {
              const active = editing === index;
              const Icon = ICONS[element.type];
              const timeline = timelineOf(element, draft.elements);
              const summary = elementSummary(element, assets);
              return (
                <button
                  key={element.uid} type="button" aria-pressed={active} aria-label={t('overlay.selectAction', { number: index + 1 })} onClick={() => onEdit(index)}
                  onMouseEnter={() => onHover(index)} onMouseLeave={() => onHover(undefined)} onFocus={() => onHover(index)} onBlur={() => onHover(undefined)}
                  className={cn(
                    'group flex min-w-0 cursor-pointer items-center gap-3 rounded-xl border p-2.5 pr-2 text-left text-sm shadow-card transition-[background-color,border-color,transform]',
                    'hover:-translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 active:translate-y-0',
                    active ? 'border-accent bg-accent-soft' : 'border-line-strong bg-raised hover:border-accent/60 hover:bg-active',
                  )}
                >
                  <span className={cn('relative grid size-9 shrink-0 place-items-center rounded-lg transition-colors [&_svg]:size-[18px]', active ? 'bg-accent text-on-accent' : 'bg-accent-soft text-accent')}>
                    <Icon aria-hidden />
                    <span aria-hidden className="absolute -top-1.5 -right-1.5 grid size-[18px] place-items-center rounded-full border border-line-strong bg-surface text-[10px] font-bold text-fg">{index + 1}</span>
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex min-w-0 items-center gap-2">
                      <span title={summary} className="min-w-0 truncate font-semibold text-fg">{summary ?? t(`overlay.types.${element.type}`)}</span>
                      <span className="ml-auto shrink-0 text-xs text-fg-muted">{element.delaySeconds ? `+${element.delaySeconds}s · ` : ''}{element.durationSeconds}s</span>
                    </span>
                    <span className="min-w-0 truncate text-xs text-fg-muted">{t(`overlay.shortTypes.${element.type}`)}</span>
                    <span aria-hidden className="relative mt-1 block h-1 w-full rounded-full bg-line">
                      <span className={cn('absolute inset-y-0 rounded-full', active ? 'bg-accent' : 'bg-fg-muted/60')} style={timeline} />
                    </span>
                  </span>
                  <ChevronRight aria-hidden className={cn('size-4 shrink-0 transition-transform group-hover:translate-x-0.5', active ? 'text-accent' : 'text-fg-muted group-hover:text-fg')} />
                </button>
              );
            })}
          <div role="group" aria-label={t('overlay.addAction')} className="mt-1 flex flex-col gap-1.5">
            <span aria-hidden className="flex items-center gap-1.5 px-1 text-xs font-semibold tracking-wide text-fg-muted uppercase"><Plus className="size-3.5" />{t('overlay.addAction')}</span>
            <div className="grid grid-cols-2 gap-1.5">
              {TYPES.map((type) => {
                const Icon = ICONS[type];
                return (
                  <Button key={type} size="sm" className="justify-start" disabled={full} aria-label={t('overlay.addActionOf', { type: t(`overlay.types.${type}`) })} onClick={() => onAdd(type)}>
                    <Icon aria-hidden />{t(`overlay.shortTypes.${type}`)}
                  </Button>
                );
              })}
            </div>
          </div>
        </div>
        <div className="flex min-w-0 flex-col">
          {selected && editing !== undefined
            ? <>
              <div className="flex min-w-0 items-center gap-3 px-4 pt-4">
                <h3 className="m-0 shrink-0 text-sm font-semibold whitespace-nowrap text-fg">{t('overlay.actionNumber', { number: editing + 1 })}</h3>
                <div className="flex items-center gap-1.5">
                  <Button size="iconSm" aria-label={t('overlay.moveUp')} title={t('overlay.moveUp')} disabled={editing === 0} onClick={() => onMove(editing, -1)}><ArrowUp aria-hidden /></Button>
                  <Button size="iconSm" aria-label={t('overlay.moveDown')} title={t('overlay.moveDown')} disabled={editing === draft.elements.length - 1} onClick={() => onMove(editing, 1)}><ArrowDown aria-hidden /></Button>
                  <Button size="iconSm" aria-label={t('overlay.duplicateAction')} title={t('overlay.duplicateAction')} disabled={full} onClick={() => onDuplicate(editing)}><Copy aria-hidden /></Button>
                  <span aria-hidden className="mx-1 h-5 w-px bg-line-strong" />
                  <Button size="iconSm" variant="danger" aria-label={t('overlay.removeAction')} title={t('overlay.removeAction')} onClick={() => onRemoveElement(editing)}><Trash2 aria-hidden /></Button>
                </div>
              </div>
              <ElementEditor
                key={selected.uid} id={`${id}-element-${selected.uid}`} element={selected} item={item} assets={assets} assetUrl={assetUrl} width={width} height={height}
                onChange={(changes) => onElementChange(editing, changes)} onTypeChange={() => onTypeChange(editing)} onAttach={(asset) => onAttach(editing, asset)}
              />
            </>
            : <div className="grid min-h-56 flex-1 place-items-center p-6">
              <div role="status" data-testid="overlay-empty-element" className="flex w-full max-w-sm flex-col items-center gap-2 rounded-xl border border-dashed border-line-strong bg-bg/40 px-6 py-8 text-center">
                <MousePointerClick aria-hidden className="size-7 text-fg-muted" />
                <p className="m-0 text-sm font-semibold text-fg">{t('overlay.chooseActionTitle')}</p>
                <p className="m-0 text-sm leading-relaxed text-fg-muted">{t('overlay.chooseAction')}</p>
              </div>
            </div>}
        </div>
      </div>
      <div data-testid="overlay-editor-footer" className="flex flex-wrap items-center justify-between gap-3 rounded-b-2xl border-t border-line bg-surface px-5 py-3 sm:px-6">
        <div className="flex min-w-0 flex-1 basis-48 flex-wrap items-center gap-x-2 gap-y-1">
          <Label htmlFor={`${id}-cooldown`} className="shrink-0 whitespace-nowrap">{t('overlay.cooldown')}</Label>
          <Input id={`${id}-cooldown`} className="h-8 w-20 shrink-0 px-2.5" type="number" min={0} max={MAX_COOLDOWN_SECONDS} step={1}
            aria-describedby={`${id}-cooldown-hint`} value={draft.cooldownSeconds}
            onChange={(event) => onChange({ ...draft, cooldownSeconds: Number(event.target.value) })} />
          <span id={`${id}-cooldown-hint`} title={t('overlay.cooldownHint')} className="min-w-0 truncate text-xs text-fg-muted">{t('overlay.cooldownHint')}</span>
          <span title={t('overlay.queuedHint')} className="@2xl:ml-3">
            <Checkbox checked={draft.queued} onChange={(event) => onChange({ ...draft, queued: event.target.checked })}>{t('overlay.queued')}</Checkbox>
          </span>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {dirty && <span role="status" className="text-xs font-medium text-warn">{t('overlay.unsaved')}</span>}
          {item.configured && <ConfirmButton size="sm" icon={false} label={t('overlay.removeConfiguration')} question={t('overlay.removeQuestion', { event: label })} pending={removePending} onConfirm={onRemove}>
            {t('overlay.removeConfiguration')}
          </ConfirmButton>}
          <Button size="sm" variant="primary" disabled={savePending || draft.elements.length === 0 || !isCooldownValid(draft.cooldownSeconds) || !draft.elements.every(isElementReady)} onClick={onSave}>{t('overlay.saveActions')}</Button>
        </div>
      </div>
    </Card>
  );
};
