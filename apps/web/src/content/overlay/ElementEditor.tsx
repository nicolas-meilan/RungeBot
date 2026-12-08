import { Image, MonitorPlay, Trash2 } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { OverlayAsset, OverlayCatalogItem, OverlayElementType } from '@runge-bot/contracts/overlay';
import { Button } from '../../ui/Button';
import { Checkbox, Field, Input } from '../../ui/form';
import { Select } from '../../ui/Select';
import { cn } from '../../ui/cn';
import {
  alignLayout, elementLayout, hasCanvasBox, initialConfig, isAudibleAsset, MAX_SECONDS, MAX_TEXT_LENGTH, triggerLabel, variablesFor,
  type ElementDraft, type Layout,
} from './overlayModel';

type CodeTab = 'html' | 'css' | 'js';
type TemplateField = HTMLInputElement | HTMLTextAreaElement;

const codeClass = 'w-full resize-y rounded-lg border border-line-strong bg-[#11141c] px-3 py-3 font-mono text-[13px] leading-relaxed text-fg focus-visible:border-accent focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/20';
const rangeClass = 'h-2 w-full cursor-pointer appearance-none rounded-full bg-line-strong accent-accent focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-accent/30';

/** The voices of the browser that edits; OBS has its own, so the name is a preference. */
const subscribeVoices = (notify: () => void) => {
  if (typeof speechSynthesis === 'undefined') return () => undefined;
  speechSynthesis.addEventListener('voiceschanged', notify);
  return () => speechSynthesis.removeEventListener('voiceschanged', notify);
};
let voiceNames: string[] = [];
const readVoices = () => {
  const names = typeof speechSynthesis === 'undefined' ? [] : speechSynthesis.getVoices().map((voice) => voice.name);
  if (names.join('\n') !== voiceNames.join('\n')) voiceNames = names;
  return voiceNames;
};

const Volume = ({ id, label, value, onChange }: { id: string; label: string; value: number; onChange: (value: number) => void }) => (
  <Field label={label} htmlFor={id}>
    <input id={id} aria-label={label} type="range" min={0} max={100} step={1} value={value} onChange={(event) => onChange(Number(event.target.value))} className={rangeClass} />
  </Field>
);

const LayoutFields = ({ id, name, layout, width, height, onChange }: {
  id: string; name: string; layout: Layout; width: number; height: number; onChange: (layout: Layout) => void;
}) => {
  const { t } = useTranslation();
  const limits = { x: width - layout.width, y: height - layout.height, width: width - layout.x, height: height - layout.y };
  return (
    <div className="flex flex-col gap-3" aria-label={t('overlay.positionSize', { name })}>
      {(['horizontal', 'vertical'] as const).map((axis) => (
        <div key={axis} className="flex flex-wrap gap-1" aria-label={t(`overlay.layout.${axis}Alignment`, { name })}>
          {(['start', 'center', 'end'] as const).map((place) => (
            <Button key={place} size="sm" variant="ghost" onClick={() => onChange(alignLayout(layout, axis, place, width, height))}>{t(`overlay.layout.${axis}.${place}`)}</Button>
          ))}
        </div>
      ))}
      <div className="grid grid-cols-4 gap-2 sm:max-w-xl">
        {(['x', 'y', 'width', 'height'] as const).map((key) => (
          <Field key={key} label={t(`overlay.layout.${key}`)} htmlFor={`${id}-${key}`}>
            <Input id={`${id}-${key}`} aria-label={`${name} ${t(`overlay.layout.${key}`)}`} type="number" min={key === 'width' || key === 'height' ? 48 : 0} max={Math.max(0, limits[key])}
              className="w-20 px-2.5" value={layout[key]} onChange={(event) => onChange({ ...layout, [key]: Number(event.target.value) })} />
          </Field>
        ))}
      </div>
    </div>
  );
};

/** The settings of one element: its type, timing, content, and box. */
export const ElementEditor = ({ id, element, item, assets, assetUrl, width, height, onChange, onTypeChange, onAttach }: {
  id: string;
  element: ElementDraft;
  item: OverlayCatalogItem;
  assets: OverlayAsset[];
  assetUrl: (asset: OverlayAsset) => string;
  width: number;
  height: number;
  onChange: (changes: Partial<ElementDraft>) => void;
  onTypeChange: () => void;
  onAttach: (asset: OverlayAsset) => void;
}) => {
  const { t } = useTranslation();
  const [codeTab, setCodeTab] = useState<CodeTab>('html');
  const [showVariables, setShowVariables] = useState(false);
  const [field, setField] = useState<TemplateField | null>(null);
  const voices = useSyncExternalStore(subscribeVoices, readVoices, () => voiceNames);
  const { config } = element;
  const asset = element.assetId === undefined ? undefined : assets.find((candidate) => candidate.id === element.assetId);
  const setConfig = (changes: Record<string, unknown>) => onChange({ config: { ...config, ...changes } });

  /** Puts the variable where the cursor is in the element's template field. */
  const insert = (token: string) => {
    const key = element.type === 'html' ? 'html' : element.type === 'iframe' ? 'url' : 'text';
    if (element.type === 'html') setCodeTab('html');
    const current = String(config[key] ?? '');
    const start = field?.selectionStart ?? current.length;
    const end = field?.selectionEnd ?? start;
    setConfig({ [key]: `${current.slice(0, start)}${token}${current.slice(end)}` });
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const name = element.type === 'media' ? asset?.originalName ?? t('overlay.types.media') : element.type === 'iframe' ? t('overlay.externalPage') : t(`overlay.types.${element.type}`);
  return (
    <section aria-label={t('overlay.actionSettings')} className="flex min-w-0 flex-col gap-3 border-t border-line p-3 sm:p-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label={t('overlay.actionType')} htmlFor={`${id}-type`} className="w-56">
          <Select id={`${id}-type`} value={element.type} onValueChange={(value) => {
            const type = value as OverlayElementType;
            onTypeChange();
            onChange({ type, assetId: undefined, config: initialConfig(type, width, height) });
            setCodeTab('html');
          }} options={(['media', 'html', 'iframe', 'text'] as const).map((type) => ({ value: type, label: t(`overlay.types.${type}`) }))} />
        </Field>
        <Field label={t('overlay.duration')} htmlFor={`${id}-duration`} className="w-28 shrink-0 [&_label]:whitespace-nowrap">
          <Input id={`${id}-duration`} className="w-24 px-2.5" type="number" min={1} max={MAX_SECONDS} value={element.durationSeconds} onChange={(event) => onChange({ durationSeconds: Number(event.target.value) })} />
        </Field>
        <Field label={t('overlay.delay')} htmlFor={`${id}-delay`} className="w-28 shrink-0 [&_label]:whitespace-nowrap">
          <Input id={`${id}-delay`} className="w-24 px-2.5" type="number" min={0} max={MAX_SECONDS} value={element.delaySeconds} onChange={(event) => onChange({ delaySeconds: Number(event.target.value) })} />
        </Field>
      </div>

      {element.type === 'iframe' && <Field label={t('overlay.iframeUrl')} htmlFor={`${id}-url`} hint={t('overlay.iframeHint')} className="w-full">
        <Input id={`${id}-url`} ref={setField} type="text" inputMode="url" placeholder="https://example.com/overlay" value={String(config.url ?? '')} onChange={(event) => setConfig({ url: event.target.value })} />
      </Field>}

      {element.type === 'text' && <>
        <Field label={t('overlay.textContent')} htmlFor={`${id}-text`} hint={t('overlay.textHint')} className="w-full">
          <textarea id={`${id}-text`} ref={setField} maxLength={MAX_TEXT_LENGTH} rows={3} value={String(config.text ?? '')} onChange={(event) => setConfig({ text: event.target.value })} className={codeClass} />
        </Field>
        <div className="flex flex-wrap gap-4">
          <Checkbox checked={config.visible !== false} onChange={(event) => setConfig({ visible: event.target.checked })}>{t('overlay.textVisible')}</Checkbox>
          <Checkbox checked={config.tts === true} onChange={(event) => setConfig({ tts: event.target.checked })}>{t('overlay.textTts')}</Checkbox>
        </div>
        {config.tts === true && <div className="grid gap-3 sm:grid-cols-2">
          <Volume id={`${id}-tts-volume`} label={t('overlay.ttsVolume', { volume: Number(config.ttsVolume ?? 100) })} value={Number(config.ttsVolume ?? 100)} onChange={(ttsVolume) => setConfig({ ttsVolume })} />
          <Field label={t('overlay.ttsVoice')} htmlFor={`${id}-tts-voice`} hint={t('overlay.ttsVoiceHint')}>
            <Input id={`${id}-tts-voice`} list={`${id}-voices`} maxLength={100} value={String(config.ttsVoice ?? '')} onChange={(event) => setConfig({ ttsVoice: event.target.value })} />
            <datalist id={`${id}-voices`}>{voices.map((voice) => <option key={voice} value={voice} />)}</datalist>
          </Field>
        </div>}
      </>}

      {element.type === 'html' && <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-line bg-bg/50 p-3">
        <div role="tablist" aria-label={t('overlay.htmlEditorTabs')} className="flex gap-1 rounded-lg border border-line bg-bg p-1">
          {(['html', 'css', 'js'] as const).map((tab) => (
            <button key={tab} id={`${id}-code-tab-${tab}`} type="button" role="tab" aria-selected={codeTab === tab} aria-controls={`${id}-code`} onClick={() => setCodeTab(tab)}
              className={cn('rounded-md px-3 py-1.5 text-sm', codeTab === tab ? 'bg-active font-medium text-fg shadow-card' : 'text-fg-muted hover:text-fg')}>{t(`overlay.htmlTabs.${tab}`)}</button>
          ))}
        </div>
        <Field label={t(`overlay.htmlTabs.${codeTab}`)} htmlFor={`${id}-code`} hint={codeTab === 'html' ? t('overlay.htmlVariableHint') : undefined}>
          <textarea id={`${id}-code`} ref={codeTab === 'html' ? setField : undefined} aria-labelledby={`${id}-code-tab-${codeTab}`} rows={12} spellCheck={false} autoCapitalize="off" autoCorrect="off"
            value={String(config[codeTab] ?? '')} onChange={(event) => setConfig({ [codeTab]: event.target.value })} className={codeClass} />
        </Field>
      </div>}

      {element.type !== 'media' && <div className="flex flex-col gap-2 border-t border-line pt-2" aria-label={t('overlay.variablesTitle', { event: triggerLabel(item) })}>
        <Button size="sm" variant="ghost" className="self-start" aria-expanded={showVariables} onClick={() => setShowVariables((shown) => !shown)}>{t('editorGuide.helpButton')}</Button>
        {showVariables && <div className="flex flex-wrap gap-1.5">
          {variablesFor(item).map((token) => <Button key={token} size="sm" variant="ghost" aria-label={t('overlay.insertVariable', { variable: token })} onClick={() => insert(token)}>{token}</Button>)}
        </div>}
      </div>}

      {element.type === 'media' && <>
        <Field label={t('overlay.attachAsset')} htmlFor={`${id}-asset`} hint={asset ? undefined : t('overlay.mediaNeedsFile')} className="min-w-0 sm:max-w-xl">
          <Select id={`${id}-asset`} value={asset ? String(asset.id) : undefined} placeholder={t('overlay.chooseAsset')}
            onValueChange={(value) => { const chosen = assets.find((candidate) => String(candidate.id) === value); if (chosen) onAttach(chosen); }}
            options={assets.map((candidate) => ({ value: String(candidate.id), label: `${candidate.originalName} / ${candidate.mediaType}` }))} />
        </Field>
        {asset && <div className="flex min-w-0 flex-col gap-2 rounded-lg border border-line bg-raised p-2 text-xs">
          <div className="flex items-center gap-2">
            {asset.mediaType.startsWith('audio/') ? <span aria-hidden>♫</span> : asset.mediaType.startsWith('video/') ? <MonitorPlay aria-hidden /> : <Image aria-hidden />}
            <span className="min-w-0 flex-1 truncate">{asset.originalName}</span>
            <Button size="iconSm" variant="ghost" aria-label={t('overlay.removeAsset')} onClick={() => onChange({ assetId: undefined })}><Trash2 aria-hidden /></Button>
          </div>
          {asset.mediaType.startsWith('audio/') && <audio aria-label={t('overlay.playAudio', { name: asset.originalName })} src={assetUrl(asset)} controls preload="metadata" className="w-full">
            <track kind="captions" src="data:text/vtt,WEBVTT" srcLang="en" label="Captions" />
          </audio>}
          {isAudibleAsset(asset) && <Volume id={`${id}-volume`} label={t('overlay.assetVolume', { volume: Number(config.volume ?? 100) })} value={Number(config.volume ?? 100)} onChange={(volume) => setConfig({ volume })} />}
        </div>}
      </>}

      {hasCanvasBox(element, asset) && <LayoutFields id={`${id}-layout`} name={name} layout={elementLayout(config, width, height)} width={width} height={height} onChange={(layout) => setConfig({ layout })} />}
    </section>
  );
};
