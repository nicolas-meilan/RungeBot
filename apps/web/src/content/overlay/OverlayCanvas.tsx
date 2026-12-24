import { MonitorPlay, Play } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import type { OverlayAsset, OverlaySettings } from '@runge-bot/contracts/overlay';
import { richTextOf, textStyleOf } from '@runge-bot/contracts/overlayText';
import { Button } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { Input, Label } from '../../ui/form';
import { cn } from '../../ui/cn';
import { CanvasStage, fittedCanvasStyle, type StageBox } from './CanvasStage';
import {
  composeHtmlDocument, elementLayout, hasCanvasBox, type ElementDraft, type Layout,
} from './overlayModel';
import { RichTextPreview } from './RichTextPreview';

export type CanvasTab = 'edit' | 'preview';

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
  const assetOf = (element: ElementDraft) => (element.assetId === undefined ? undefined : assets.find((asset) => asset.id === element.assetId));
  const indexOf = (uid: string) => elements.findIndex((element) => element.uid === uid);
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

  const box = (element: ElementDraft, index: number): StageBox => {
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
    return { key: element.uid, name, layout, content, look: editing === index ? 'selected' : highlighted === index ? 'highlighted' : undefined };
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
          <CanvasStage
            width={width} height={height} boxes={boxes} empty={t('overlay.layout.empty')}
            onSelect={(uid) => onSelectElement(indexOf(uid))} onLayoutChange={(uid, layout) => onLayoutChange(indexOf(uid), layout)}
          />
        </div>
      </div>
      <div role="tabpanel" aria-label={t('overlay.previewTitle')} hidden={tab !== 'preview'} className="flex flex-col gap-3">
        <div role="region" aria-label={t('overlay.previewTitle')} data-testid="overlay-preview-canvas-viewport" className="flex justify-center rounded-xl">
          {previewUrl
            ? <div ref={previewBox} className="relative shrink-0 overflow-hidden rounded-xl border border-line-strong bg-[#11141c]" style={fittedCanvasStyle(width, height)}>
              <iframe
                key={previewUrl} ref={previewFrame} title={t('overlay.previewTitle')} src={previewUrl} allow="autoplay" className="absolute top-0 left-0 border-0 bg-transparent"
                style={{ width: `${width}px`, height: `${height}px`, transform: `scale(${previewScale})`, transformOrigin: '0 0' }}
              />
            </div>
            : <div className="shrink-0 rounded-xl border border-dashed border-line-strong" style={fittedCanvasStyle(width, height)} />}
        </div>
      </div>
      <div className="flex justify-end">
        <CanvasSizeForm key={`${saved.width}x${saved.height}`} id={id} saved={saved} pending={savePending} onChange={onSizeChange} onSave={onSaveSize} />
      </div>
    </Card>
  );
};
