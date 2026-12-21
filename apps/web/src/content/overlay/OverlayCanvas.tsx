import { MonitorPlay, Play } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { OverlayAsset, OverlaySettings } from '@runge-bot/contracts/overlay';
import { richTextOf, textStyleOf } from '@runge-bot/contracts/overlayText';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { Input, Label } from '../../ui/form';
import { cn } from '../../ui/cn';
import {
  composeHtmlDocument, elementLayout, hasCanvasBox, moveLayout, resizeLayout, type ElementDraft, type Layout,
} from './overlayModel';
import { RichTextPreview } from './RichTextPreview';

export type CanvasTab = 'edit' | 'preview';
type Interaction = { index: number; mode: 'move' | 'resize'; startX: number; startY: number; layout: Layout };

const SIZE = /^([0-9]{1,4})x([0-9]{1,4})$/;
const parseSize = (text: string): OverlaySettings | undefined => {
  const match = SIZE.exec(text);
  if (!match) return undefined;
  const size = { width: Number(match[1]), height: Number(match[2]) };
  return size.width >= 320 && size.width <= 7680 && size.height >= 240 && size.height <= 4320 ? size : undefined;
};

/** Keeps digits and one `x`: "1920 x 1080" becomes "1920x1080". */
const cleanSize = (value: string) => {
  const normalized = value.toLowerCase().replace(/[^0-9x]/g, '').replace(/x+/g, 'x');
  const separator = normalized.indexOf('x');
  return separator < 0 ? normalized : `${normalized.slice(0, separator)}x${normalized.slice(separator + 1).replace(/x/g, '')}`;
};

// Low enough to leave the selected element's settings in view under it.
const CANVAS_MAX_HEIGHT = 'min(45dvh, 520px)';

const tabClass = (active: boolean) => cn('rounded-md px-3 py-1.5 text-sm font-medium', active ? 'bg-active text-fg shadow-card' : 'text-fg-muted hover:text-fg');

/** The resolution field, under the canvas on the right: what is typed moves the canvas at once, and Save stores it. */
const CanvasSizeForm = ({ id, saved, pending, onChange, onSave }: {
  id: string;
  saved: OverlaySettings;
  pending: boolean;
  onChange: (size: OverlaySettings) => void;
  onSave: (size: OverlaySettings) => void;
}) => {
  const { t } = useTranslation();
  const [text, setText] = useState(`${saved.width}x${saved.height}`);
  const size = parseSize(text);
  return (
    <div className="flex min-w-0 flex-nowrap items-center gap-2">
      <Label htmlFor={`${id}-canvas-size`} className="sr-only">{t('overlay.canvasSize')}</Label>
      <Input
        id={`${id}-canvas-size`} className="h-8 w-28 shrink-0 px-2.5 font-mono text-xs" title={t('overlay.canvasSize')} type="text" pattern="[0-9]{1,4}x[0-9]{1,4}" maxLength={9}
        placeholder="1920x1080" value={text} disabled={pending}
        onChange={(event) => {
          const next = cleanSize(event.target.value);
          setText(next);
          const parsed = parseSize(next);
          if (parsed) onChange(parsed);
        }}
      />
      <Button size="sm" variant="primary" disabled={pending || !size} onClick={() => size && onSave(size)}>{t('overlay.saveCanvas')}</Button>
    </div>
  );
};

/** The canvas card: the editing canvas, where boxes move and resize, and the browser source preview. */
export const OverlayCanvas = ({
  id, width, height, saved, savePending, elements, assets, assetUrl, editing, highlighted, previewUrl, canPreview,
  onSelectElement, onLayoutChange, onMeasured, onSizeChange, onSaveSize, onPreview, onPreviewUnavailable, previewFrame, tab, onTabChange,
}: {
  id: string;
  width: number;
  height: number;
  saved: OverlaySettings;
  savePending: boolean;
  elements: ElementDraft[];
  assets: OverlayAsset[];
  assetUrl: (asset: OverlayAsset) => string;
  editing: number | undefined;
  /** An element pointed at in the list: its box is outlined. */
  highlighted?: number;
  previewUrl: string | undefined;
  canPreview: boolean;
  onSelectElement: (index: number) => void;
  onLayoutChange: (index: number, layout: Layout) => void;
  onMeasured: (uid: string, width: number, height: number) => void;
  onSizeChange: (size: OverlaySettings) => void;
  onSaveSize: (size: OverlaySettings) => void;
  onPreview: () => void;
  onPreviewUnavailable: () => void;
  previewFrame: RefObject<HTMLIFrameElement | null>;
  /** The editing canvas, or the preview with the test button. */
  tab: CanvasTab;
  onTabChange: (tab: CanvasTab) => void;
}) => {
  const { t } = useTranslation();
  const canvas = useRef<HTMLDivElement>(null);
  const interaction = useRef<Interaction | undefined>(undefined);
  const assetOf = (element: ElementDraft) => (element.assetId === undefined ? undefined : assets.find((asset) => asset.id === element.assetId));
  const aspectRatio = `${Math.max(1, width)} / ${Math.max(1, height)}`;
  // As wide as the card, but never taller than the view: any resolution fits whole, without scroll.
  const fitted = { aspectRatio, width: `min(100%, calc(${CANVAS_MAX_HEIGHT} * ${Math.max(1, width)} / ${Math.max(1, height)}))` };
  // The preview page is laid out at the canvas resolution, as in OBS, and drawn scaled down to the fitted box.
  const previewBox = useRef<HTMLDivElement>(null);
  const [previewScale, setPreviewScale] = useState(0);
  useLayoutEffect(() => {
    const node = previewBox.current;
    if (!node) return undefined;
    const update = () => setPreviewScale(Math.min(node.clientWidth / Math.max(1, width), node.clientHeight / Math.max(1, height)));
    update();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, [width, height, tab, previewUrl]);

  const begin = (event: ReactPointerEvent<HTMLElement>, index: number, mode: Interaction['mode']) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    interaction.current = { index, mode, startX: event.clientX, startY: event.clientY, layout: elementLayout(elements[index]!.config, width, height) };
  };
  const move = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = interaction.current;
    const bounds = canvas.current?.getBoundingClientRect();
    if (!current || !bounds || bounds.width === 0 || bounds.height === 0) return;
    const dx = (event.clientX - current.startX) * (width / bounds.width);
    const dy = (event.clientY - current.startY) * (height / bounds.height);
    onLayoutChange(current.index, (current.mode === 'move' ? moveLayout : resizeLayout)(current.layout, dx, dy, width, height));
  };
  const end = () => { interaction.current = undefined; };

  const box = (element: ElementDraft, index: number) => {
    const asset = assetOf(element);
    const layout = elementLayout(element.config, width, height);
    const name = element.type === 'media' ? asset?.originalName ?? '' : element.type === 'iframe' ? t('overlay.externalPage') : t(`overlay.types.${element.type}`);
    const measured = (w: number, h: number) => { if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) onMeasured(element.uid, w, h); };
    let content: ReactNode;
    if (element.type === 'text') {
      content = <RichTextPreview lines={richTextOf(element.config.content)} style={textStyleOf(element.config.style)} canvasWidth={width} placeholder={t('overlay.textPlaceholder')} />;
    } else if (element.type === 'html') {
      content = <iframe
        title={t('overlay.types.html')} sandbox="allow-same-origin" referrerPolicy="no-referrer" className="size-full border-0 bg-transparent"
        srcDoc={composeHtmlDocument({ html: String(element.config.html ?? ''), css: String(element.config.css ?? ''), js: '' })}
        onLoad={(event) => {
          const body = event.currentTarget.contentDocument?.body;
          if (body) measured(body.scrollWidth, body.scrollHeight);
        }}
      />;
    } else if (element.type === 'iframe') {
      content = <div className="grid size-full place-items-center bg-[#252138] px-2 text-center text-xs text-white">{t('overlay.externalPage')}</div>;
    } else if (asset?.mediaType.startsWith('image/')) {
      content = <img src={assetUrl(asset)} alt={asset.originalName} draggable={false} className="size-full object-contain" onLoad={(event) => measured(event.currentTarget.naturalWidth, event.currentTarget.naturalHeight)} />;
    } else if (asset) {
      // A still frame without controls, like an image: the whole box drags. The preview tab plays it.
      content = <video src={assetUrl(asset)} muted preload="metadata" className="pointer-events-none size-full object-contain" onLoadedMetadata={(event) => measured(event.currentTarget.videoWidth, event.currentTarget.videoHeight)}>
        <track kind="captions" src="data:text/vtt,WEBVTT" srcLang="en" label="Captions" />
      </video>;
    }
    return (
      <div
        key={element.uid} aria-label={name}
        className={cn('absolute cursor-move touch-none overflow-hidden rounded-md border shadow-lg', editing === index ? 'border-accent ring-2 ring-accent/50' : highlighted === index ? 'border-white ring-2 ring-white/60' : 'border-white/70')}
        style={{ left: `${layout.x / width * 100}%`, top: `${layout.y / height * 100}%`, width: `${layout.width / width * 100}%`, height: `${layout.height / height * 100}%`, zIndex: index + 1 }}
        onPointerDown={(event) => {
          if ((event.target as HTMLElement).closest('button')) return;
          onSelectElement(index);
          begin(event, index, 'move');
        }}
      >
        {content}
        <button
          type="button" aria-label={t('overlay.resizeElement', { name })}
          onPointerDown={(event) => { event.stopPropagation(); begin(event, index, 'resize'); }}
          className="absolute right-0 bottom-0 size-4 cursor-nwse-resize border-t-2 border-l-2 border-white bg-accent"
        />
      </div>
    );
  };
  const boxes = elements.flatMap((element, index) => (hasCanvasBox(element, assetOf(element)) ? [box(element, index)] : []));

  return (
    <Card aria-labelledby={`${id}-layout-title`} className="min-h-0 gap-3 p-4 sm:p-5">
      {/* The tabs sit by the title, so the test button showing up on the right never moves them. */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-1">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent [&_svg]:size-[18px]"><MonitorPlay aria-hidden /></span>
          <h2 id={`${id}-layout-title`} className="m-0 text-base font-semibold text-fg">{t('overlay.canvasTitle')}</h2>
          <div role="tablist" aria-label={t('overlay.canvasViews')} className="flex rounded-lg border border-line bg-bg p-1">
            <button type="button" role="tab" aria-selected={tab === 'edit'} onClick={() => onTabChange('edit')} className={tabClass(tab === 'edit')}>{t('overlay.layout.title')}</button>
            <button type="button" role="tab" aria-selected={tab === 'preview'} onClick={() => {
              onTabChange('preview');
              if (!previewUrl) onPreviewUnavailable();
            }} className={tabClass(tab === 'preview')}>{t('overlay.previewTitle')}</button>
          </div>
        </div>
        {tab === 'preview' && <Button size="sm" disabled={!canPreview} data-first-create="overlay-test" onClick={onPreview}><Play aria-hidden />{t('overlay.previewTrigger')}</Button>}
      </div>
      <div role="tabpanel" aria-label={t('overlay.layout.title')} hidden={tab !== 'edit'}>
        <div role="region" aria-label={t('overlay.layout.title')} data-testid="overlay-editing-canvas-viewport" className="flex justify-center rounded-xl">
          <div ref={canvas} data-overlay-canvas className="relative shrink-0 touch-none overflow-hidden rounded-xl border border-line-strong bg-[#11141c]" style={fitted} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
            {boxes}
            {boxes.length === 0 && <p className="absolute inset-0 m-auto flex items-center justify-center text-center text-xs text-white/60">{t('overlay.layout.empty')}</p>}
          </div>
        </div>
      </div>
      <div role="tabpanel" aria-label={t('overlay.previewTitle')} hidden={tab !== 'preview'} className="flex flex-col gap-3">
        <div role="region" aria-label={t('overlay.previewTitle')} data-testid="overlay-preview-canvas-viewport" className="flex justify-center rounded-xl">
          {previewUrl
            ? <div ref={previewBox} className="relative shrink-0 overflow-hidden rounded-xl border border-line-strong bg-[#11141c]" style={fitted}>
              <iframe
                key={previewUrl} ref={previewFrame} title={t('overlay.previewTitle')} src={previewUrl} allow="autoplay" className="absolute top-0 left-0 border-0 bg-transparent"
                style={{ width: `${width}px`, height: `${height}px`, transform: `scale(${previewScale})`, transformOrigin: '0 0' }}
              />
            </div>
            : <div className="shrink-0 rounded-xl border border-dashed border-line-strong" style={fitted} />}
        </div>
      </div>
      <div className="flex justify-end">
        <CanvasSizeForm key={`${saved.width}x${saved.height}`} id={id} saved={saved} pending={savePending} onChange={onSizeChange} onSave={onSaveSize} />
      </div>
    </Card>
  );
};
