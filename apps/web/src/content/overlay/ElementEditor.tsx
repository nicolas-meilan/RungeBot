import { FolderOpen, Image, MonitorPlay, Trash2 } from 'lucide-react';
import { lazy, Suspense, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { OverlayAsset, OverlayCatalogItem, OverlayElementType } from '@runge-bot/contracts/overlay';
import { richTextOf, textStyleOf } from '@runge-bot/contracts/overlayText';
import { overlayVariablesFor } from '../../docs/reference';
import { pick, useDocsLanguage } from '../../docs/shared';
import { TemplateHelp, useTemplateField } from '../../docs/TemplateHelp';
import type { TemplateTarget } from '../../docs/templateTarget';
import { TemplateField } from '../template/TemplateField';
import { Button } from '../../ui/Button';
import { Checkbox, Field, Input } from '../../ui/form';
import { Select } from '../../ui/Select';
import { cn } from '../../ui/cn';
import { Volume } from '../../ui/Volume';
import { AssetPicker } from './AssetPicker';
import { LayoutFields } from './LayoutFields';
import {
  elementLayout, hasCanvasBox, initialConfig, isAudibleAsset, MAX_SECONDS, type ElementDraft,
} from './overlayModel';

type CodeTab = 'html' | 'css' | 'js';

// The editors are loaded when an element needs them: the rest of the panel does not download them.
const CodeEditor = lazy(() => import('./CodeEditor'));
const RichTextEditor = lazy(() => import('./RichTextEditor'));
const editorFallback = <div className="min-h-40 animate-pulse rounded-lg border border-line bg-[#11141c]" />;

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

/** Whole seconds, with the unit inside the field. */
const SecondsInput = ({ id, value, min, onChange }: { id: string; value: number; min: number; onChange: (value: number) => void }) => {
  const { t } = useTranslation();
  return (
    <div className="relative">
      <Input id={id} className="w-full pr-6 pl-2.5" type="number" min={min} max={MAX_SECONDS} value={value} onChange={(event) => onChange(Number(event.target.value))} />
      <span aria-hidden className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-xs text-fg-muted">{t('overlay.secondsUnit')}</span>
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
  const voices = useSyncExternalStore(subscribeVoices, readVoices, () => voiceNames);
  const { config } = element;
  const asset = element.assetId === undefined ? undefined : assets.find((candidate) => candidate.id === element.assetId);
  const setConfig = (changes: Record<string, unknown>) => onChange({ config: { ...config, ...changes } });
  // The variables of this trigger, written out ({DATA...} of its event or its command's arguments).
  const variables = useMemo(() => overlayVariablesFor(item.trigger, item.arguments), [item.trigger, item.arguments]);
  const { field: urlField, target: urlTarget } = useTemplateField();
  const language = useDocsLanguage();
  // The code editor's completions: every complete variable, with what it is.
  const codeVariables = useMemo(() => variables.filter(({ name }) => !name.includes('<')).map((entry) => ({ name: entry.name, description: pick(entry.description, language) })), [variables, language]);
  const code = useRef<{ insert: (text: string) => void; focus: () => void }>(null);
  const htmlTarget: TemplateTarget = { insert: (text) => code.current?.insert(text), focus: () => code.current?.focus() };

  const name = element.type === 'media' ? asset?.originalName ?? t('overlay.types.media') : element.type === 'iframe' ? t('overlay.externalPage') : t(`overlay.types.${element.type}`);
  return (
    <section aria-label={t('overlay.actionSettings')} className="flex min-w-0 flex-col gap-3 p-4">
      <Field label={t('overlay.actionType')} htmlFor={`${id}-type`} className="w-full max-w-64">
          <Select id={`${id}-type`} value={element.type} onValueChange={(value) => {
            const type = value as OverlayElementType;
            onTypeChange();
            onChange({ type, assetId: undefined, config: initialConfig(type, width, height) });
            setCodeTab('html');
          }} options={(['media', 'html', 'iframe', 'text'] as const).map((type) => ({ value: type, label: t(`overlay.types.${type}`) }))} />
      </Field>

      {element.type === 'iframe' && <Field label={t('overlay.iframeUrl')} labelAction={<TemplateHelp variables={variables} target={urlTarget} />} htmlFor={`${id}-url`} className="w-full max-w-xl">
        <TemplateField key={element.uid} ref={urlField} id={`${id}-url`} label={t('overlay.iframeUrl')} variables={variables} singleLine placeholder="https://example.com/overlay" value={String(config.url ?? '')} onChange={(url) => setConfig({ url })} />
      </Field>}

      {element.type === 'text' && <>
        <Field label={t('overlay.textContent')} htmlFor={`${id}-text`} hint={t('overlay.textHint')} className="w-full">
          <Suspense fallback={editorFallback}>
            <RichTextEditor
              key={element.uid} id={`${id}-text`} lines={richTextOf(config.content)} style={textStyleOf(config.style)}
              variables={variables} endpointFields={item.endpointFields ?? []}
              onChange={(content) => setConfig({ content })} onStyleChange={(style) => setConfig({ style })}
            />
          </Suspense>
        </Field>
        <div className="flex flex-wrap gap-4">
          <Checkbox checked={config.visible !== false} onChange={(event) => setConfig({ visible: event.target.checked })}>{t('overlay.textVisible')}</Checkbox>
          <Checkbox checked={config.tts === true} onChange={(event) => setConfig({ tts: event.target.checked })}>{t('overlay.textTts')}</Checkbox>
        </div>
        {config.tts === true && <div className="flex flex-col gap-3">
          <Volume id={`${id}-tts-volume`} label={t('overlay.ttsVolume', { volume: Number(config.ttsVolume ?? 100) })} value={Number(config.ttsVolume ?? 100)} onChange={(ttsVolume) => setConfig({ ttsVolume })} />
          <Field label={t('overlay.ttsVoice')} htmlFor={`${id}-tts-voice`} hint={t('overlay.ttsVoiceHint')} className="max-w-sm">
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
        <Field
          label={t(`overlay.htmlTabs.${codeTab}`)}
          labelAction={codeTab === 'html' ? <TemplateHelp variables={variables} target={htmlTarget} /> : undefined}
          htmlFor={`${id}-code`}
          hint={t(codeTab === 'html' ? 'overlay.htmlVariableHint' : 'overlay.codeEventHint')}
        >
          <Suspense fallback={editorFallback}>
            <CodeEditor
              key={`${element.uid}-${codeTab}`} ref={code} id={`${id}-code`} labelledBy={`${id}-code-tab-${codeTab}`} language={codeTab}
              variables={codeVariables} value={String(config[codeTab] ?? '')} onChange={(value) => setConfig({ [codeTab]: value })}
            />
          </Suspense>
        </Field>
      </div>}

      {element.type === 'media' && <>
        {!asset && <div className="flex w-full max-w-md flex-col items-start gap-2 rounded-lg border border-dashed border-line-strong p-3">
          <p className="m-0 text-xs text-fg-muted">{t('overlay.mediaNeedsFile')}</p>
          <AssetPicker assets={assets} currentId={undefined} assetUrl={assetUrl} onChoose={onAttach}>
            <Button size="sm" variant="primary"><FolderOpen aria-hidden />{t('overlay.chooseAsset')}</Button>
          </AssetPicker>
        </div>}
        {asset && <div className="flex w-full max-w-md min-w-0 flex-col gap-2 rounded-lg border border-line bg-raised p-2 text-xs">
          <div className="flex items-center gap-2">
            {asset.mediaType.startsWith('audio/') ? <span aria-hidden>♫</span> : asset.mediaType.startsWith('video/') ? <MonitorPlay aria-hidden /> : <Image aria-hidden />}
            <span className="min-w-0 flex-1 truncate">{asset.originalName}</span>
            <AssetPicker assets={assets} currentId={asset.id} assetUrl={assetUrl} onChoose={onAttach}>
              <Button size="sm"><FolderOpen aria-hidden />{t('overlay.changeAsset')}</Button>
            </AssetPicker>
            <Button size="iconSm" variant="ghost" aria-label={t('overlay.removeAsset')} onClick={() => onChange({ assetId: undefined })}><Trash2 aria-hidden /></Button>
          </div>
          {asset.mediaType.startsWith('audio/') && <audio aria-label={t('overlay.playAudio', { name: asset.originalName })} src={assetUrl(asset)} controls preload="metadata" className="w-full">
            <track kind="captions" src="data:text/vtt,WEBVTT" srcLang="en" label="Captions" />
          </audio>}
          {isAudibleAsset(asset) && <Volume id={`${id}-volume`} label={t('overlay.assetVolume', { volume: Number(config.volume ?? 100) })} value={Number(config.volume ?? 100)} onChange={(volume) => setConfig({ volume })} />}
        </div>}
      </>}

      <div className="flex flex-wrap items-end gap-x-5 gap-y-3 border-t border-line pt-3">
        <div className="flex items-end gap-2">
          <Field label={t('overlay.duration')} htmlFor={`${id}-duration`} className="w-20 shrink-0 [&_label]:whitespace-nowrap">
            <SecondsInput id={`${id}-duration`} min={1} value={element.durationSeconds} onChange={(durationSeconds) => onChange({ durationSeconds })} />
          </Field>
          <Field label={t('overlay.delay')} htmlFor={`${id}-delay`} className="w-20 shrink-0 [&_label]:whitespace-nowrap">
            <SecondsInput id={`${id}-delay`} min={0} value={element.delaySeconds} onChange={(delaySeconds) => onChange({ delaySeconds })} />
          </Field>
        </div>
        {hasCanvasBox(element, asset) && <LayoutFields id={`${id}-layout`} name={name} layout={elementLayout(config, width, height)} width={width} height={height} onChange={(layout) => setConfig({ layout })} />}
      </div>
    </section>
  );
};
