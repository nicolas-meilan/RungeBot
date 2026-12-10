import { ArrowDown, ArrowUp, ChevronDown, FileCode2, Image, MonitorPlay, Plus, Trash2, Type } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { OverlayAsset, OverlayCatalogItem, OverlayElementType } from '@runge-bot/contracts/overlay';
import { GuideLinks } from '../../docs/EditorGuide';
import { Button } from '../../ui/Button';
import { Card, CardHeader } from '../../ui/Card';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { Checkbox, Input, Label } from '../../ui/form';
import { cn } from '../../ui/cn';
import { ElementEditor } from './ElementEditor';
import {
  isCooldownValid, isElementReady, MAX_COOLDOWN_SECONDS, MAX_ELEMENTS, triggerLabel, type ElementDraft, type TriggerDraft,
} from './overlayModel';

const ICONS: Record<OverlayElementType, typeof Image> = { media: Image, html: FileCode2, iframe: MonitorPlay, text: Type };

/** The elements of the selected trigger, in the order they show, with Save and Remove in a footer that stays in view. */
export const TriggerEditor = ({
  id, item, draft, dirty, assets, assetUrl, width, height, editing, savePending, removePending,
  onEdit, onChange, onElementChange, onTypeChange, onAttach, onAdd, onMove, onRemoveElement, onSave, onRemove,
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
  onChange: (draft: TriggerDraft) => void;
  onElementChange: (index: number, changes: Partial<ElementDraft>) => void;
  onTypeChange: (index: number) => void;
  onAttach: (index: number, asset: OverlayAsset) => void;
  onAdd: () => void;
  onMove: (index: number, offset: number) => void;
  onRemoveElement: (index: number) => void;
  onSave: () => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation();
  const label = item ? triggerLabel(item) : undefined;
  return (
    <Card data-testid="overlay-elements-editor" aria-labelledby={`${id}-editor-title`}>
      <CardHeader
        id={`${id}-editor-title`} icon={<MonitorPlay aria-hidden />}
        className="flex-nowrap"
        title={label ?? t('overlay.editorTitle')}
        description={label ? t('overlay.actionsForTrigger', { event: label }) : undefined}
        actions={<Button size="sm" variant="primary" disabled={!draft || draft.elements.length >= MAX_ELEMENTS} onClick={onAdd}><Plus aria-hidden />{t('overlay.addAction')}</Button>}
      />
      {!item && <div role="status" data-testid="overlay-empty-selection" className="flex min-h-56 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line-strong bg-bg/40 px-6 py-10 text-center">
        <MonitorPlay aria-hidden className="size-7 text-fg-muted" />
        <p className="m-0 text-sm font-semibold text-fg">{t('overlay.emptySelectionTitle')}</p>
        <p className="m-0 max-w-md text-sm leading-relaxed text-fg-muted">{t('overlay.editorDescription')}</p>
        <div className="mt-2 max-w-md border-l-2 border-accent/40 pl-3 text-left">
          <span className="block text-[11px] font-semibold tracking-wider text-fg-muted uppercase">{t('editorGuide.example')}</span>
          <code className="mt-0.5 block font-mono text-xs leading-relaxed [overflow-wrap:anywhere] text-fg-soft select-all">{t('overlay.emptySelectionExample')}</code>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
          <GuideLinks page="overlay" section="elements" />
        </div>
      </div>}
      {item && draft && <>
        <Checkbox checked={draft.enabled} onChange={(event) => onChange({ ...draft, enabled: event.target.checked })}>{t('overlay.enabled')}</Checkbox>
        {draft.elements.length === 0
          ? <p className="m-0 rounded-lg border border-dashed border-line-strong p-4 text-sm text-fg-muted">{t('overlay.noActions')}</p>
          : <div className="flex flex-col gap-2">
            {draft.elements.map((element, index) => {
              const active = editing === index;
              const Icon = ICONS[element.type];
              return (
                <div key={element.uid} className={cn('overflow-hidden rounded-lg border', active ? 'border-accent/50 bg-accent-soft/20' : 'border-line bg-bg/40')}>
                  <div className="flex min-w-0 items-center gap-2 p-2">
                    <button type="button" aria-expanded={active} aria-label={t('overlay.toggleAction', { number: index + 1 })} onClick={() => onEdit(active ? undefined : index)}
                      className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-fg hover:bg-raised">
                      <Icon aria-hidden />
                      <span className="truncate font-medium">{t('overlay.actionNumber', { number: index + 1 })}</span>
                      <span className="min-w-0 truncate rounded-full bg-raised px-2 py-0.5 text-[11px] text-fg-muted">{t(`overlay.types.${element.type}`)}</span>
                      <span className="shrink-0 text-xs text-fg-muted">{element.delaySeconds ? `+${element.delaySeconds}s · ` : ''}{element.durationSeconds}s</span>
                      <ChevronDown aria-hidden className={cn('ml-auto size-4 shrink-0 transition-transform', active && 'rotate-180')} />
                    </button>
                    <Button size="iconSm" aria-label={t('overlay.moveUp')} disabled={index === 0} onClick={() => onMove(index, -1)}><ArrowUp aria-hidden /></Button>
                    <Button size="iconSm" aria-label={t('overlay.moveDown')} disabled={index === draft.elements.length - 1} onClick={() => onMove(index, 1)}><ArrowDown aria-hidden /></Button>
                    <Button size="iconSm" variant="danger" aria-label={t('overlay.removeAction')} onClick={() => onRemoveElement(index)}><Trash2 aria-hidden /></Button>
                  </div>
                  {active && <ElementEditor
                    id={`${id}-element-${element.uid}`} element={element} item={item} assets={assets} assetUrl={assetUrl} width={width} height={height}
                    onChange={(changes) => onElementChange(index, changes)} onTypeChange={() => onTypeChange(index)} onAttach={(asset) => onAttach(index, asset)}
                  />}
                </div>
              );
            })}
          </div>}
        <div data-testid="overlay-editor-footer" className="sticky bottom-0 z-10 -mx-5 -mb-5 flex flex-wrap items-center justify-between gap-3 rounded-b-2xl border-t border-line bg-surface px-5 py-4 sm:-mx-6 sm:-mb-6 sm:px-6">
          <div className="flex min-w-0 flex-1 basis-48 items-center gap-2">
            <Label htmlFor={`${id}-cooldown`} className="shrink-0 whitespace-nowrap">{t('overlay.cooldown')}</Label>
            <Input id={`${id}-cooldown`} className="h-8 w-20 shrink-0 px-2.5" type="number" min={0} max={MAX_COOLDOWN_SECONDS} step={1}
              aria-describedby={`${id}-cooldown-hint`} value={draft.cooldownSeconds}
              onChange={(event) => onChange({ ...draft, cooldownSeconds: Number(event.target.value) })} />
            <span id={`${id}-cooldown-hint`} title={t('overlay.cooldownHint')} className="min-w-0 truncate text-xs text-fg-muted">{t('overlay.cooldownHint')}</span>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {dirty && <span role="status" className="text-xs font-medium text-warn">{t('overlay.unsaved')}</span>}
            {item.configured && <ConfirmButton size="sm" icon={false} label={t('overlay.removeConfiguration')} question={t('overlay.removeQuestion', { event: label })} pending={removePending} onConfirm={onRemove}>
              {t('overlay.removeConfiguration')}
            </ConfirmButton>}
            <Button size="sm" variant="primary" disabled={savePending || draft.elements.length === 0 || !isCooldownValid(draft.cooldownSeconds) || !draft.elements.every(isElementReady)} onClick={onSave}>{t('overlay.saveActions')}</Button>
          </div>
        </div>
      </>}
    </Card>
  );
};
