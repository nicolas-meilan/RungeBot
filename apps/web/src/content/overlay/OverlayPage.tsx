import * as Dialog from '@radix-ui/react-dialog';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  overlayAssetSchema, overlayCatalogSchema, overlayPreviewSchema, overlaySettingsSchema, overlayTriggerSchema,
  type OverlayAsset, type OverlayElementType, type OverlaySettings, type OverlayTriggerInput,
} from '@runge-bot/contracts/overlay';
import { overlaySchema } from '@runge-bot/contracts/channels';
import { useCurrentChannel } from '../../channel/currentChannel';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { BackIcon, PageHeader } from '../../ui/layout';
import { explainError } from '../../ui/messages';
import { useToast } from '../../ui/Toast';
import { apiRequest } from '../../api/apiClient';
import { GuideLink, RecipeLink } from '../../docs/GuideLink';
import { RecipeSpotlight } from '../../docs/RecipeSpotlight';
import { FirstCreateCoach, useFirstCreateGuide } from '../FirstCreateGuide';
import { BaseAlertsDialog, BaseAlertsNotice } from './BaseAlertsDialog';
import { BASE_ALERT_EVENTS } from './baseAlerts';
import { BrowserSource } from './BrowserSource';
import { ConnectionPill, useOverlayConnections } from './ConnectionStatus';
import { OverlayCanvas, type CanvasTab } from './OverlayCanvas';
import { TriggerEditor } from './TriggerEditor';
import { TriggerList } from './TriggerList';
import {
  buildPreviewMessage, centeredLayout, DEFAULT_CANVAS, defaultLayout, draftFromCatalog, draftSnapshot, duplicateElement, findLinkedTrigger, initialConfig, isAudibleAsset, isVisualAsset,
  MAX_ELEMENTS, newUid, toTriggerInput, type ElementDraft, type Layout, type TriggerDraft,
} from './overlayModel';

/** The BroadcastChannel the open overlays of this browser listen to (apps/overlay/src/main.ts). */
const PREVIEW_CHANNEL = 'runge-overlay-preview';

/** The same-origin overlay page in preview mode, or nothing when the overlay lives elsewhere. */
const previewUrlOf = (url: string | undefined): string | undefined => {
  if (!url) return undefined;
  try {
    const target = new URL(url, window.location.href);
    if (target.origin !== window.location.origin) return undefined;
    target.searchParams.set('preview', '1');
    return target.toString();
  } catch {
    return undefined;
  }
};

/**
 * Broadcaster-only overlay editor: the triggers, the canvas, and each trigger's elements. The layout
 * follows the width the page has (container queries, so the menu counts): the list beside the canvas
 * with the elements under it when wide, and the list or the selected trigger, with a way back, when narrow.
 */
export const OverlayPage = () => {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const channel = useCurrentChannel();
  const id = useId();
  const basePath = channelPath(channel.id, 'overlay');
  const overlay = useChannelQuery(channel.id, 'overlay', basePath, overlaySchema);
  const connections = useOverlayConnections(channel.id);
  const settings = useChannelQuery(channel.id, 'overlay', `${basePath}/settings`, overlaySettingsSchema);
  const catalog = useChannelQuery(channel.id, 'overlay', `${basePath}/catalog`, overlayCatalogSchema);
  const assets = useChannelQuery(channel.id, 'overlay', `${basePath}/assets`, overlayAssetSchema.array());
  const saveSettings = useChannelWrite(channel.id, 'overlay', overlaySettingsSchema);
  const saveTrigger = useChannelWrite(channel.id, 'overlay', overlayTriggerSchema);
  const removeTrigger = useChannelWrite(channel.id, 'overlay');
  const [selectedKey, setSelectedKey] = useState('');
  const { trigger: linked } = useSearch({ strict: false });
  const navigate = useNavigate();
  const [draft, setDraft] = useState<TriggerDraft>();
  const [editing, setEditing] = useState<number>();
  /** The element pointed at in the list, outlined on the canvas. */
  const [hovered, setHovered] = useState<number>();
  const [typedSize, setTypedSize] = useState<OverlaySettings>();
  /** The trigger asked for while the draft had unsaved changes ('' goes back to the list). */
  const [pendingKey, setPendingKey] = useState<string>();
  const [baseAlertsOpen, setBaseAlertsOpen] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const guide = useFirstCreateGuide(channel.id, 'overlay');
  /** The last step of the guide; the ones before it follow what the channel has. */
  const [testing, setTesting] = useState(false);
  const [canvasTab, setCanvasTab] = useState<CanvasTab>('edit');
  /** Whoever comes from another page for one alert does not get the guide. */
  const [cameForAlert] = useState(!!linked);
  /** The draft as last loaded or saved: what it differs from has not been saved. */
  const [savedSnapshot, setSavedSnapshot] = useState('');
  const previewFrame = useRef<HTMLIFrameElement>(null);
  /** Elements whose box takes the natural size of their content the first time it loads. */
  const sizing = useRef(new Set<string>());

  const saved = settings.data ?? DEFAULT_CANVAS;
  const { width, height } = typedSize ?? saved;
  const url = overlay.data?.url;
  const assetList = assets.data ?? [];
  const item = catalog.data?.find((candidate) => candidate.key === selectedKey);
  const dirty = draftSnapshot(draft) !== savedSnapshot;
  const assetUrl = useCallback((asset: OverlayAsset) => new URL(asset.url, url ?? window.location.href).toString(), [url]);
  const failed = useCallback((error: unknown) => showToast({ tone: 'error', title: t('overlay.toast.operationError', { reason: explainError(error) }) }), [showToast, t]);

  useEffect(() => {
    for (const error of [overlay.error, settings.error, catalog.error, assets.error]) if (error) failed(error);
  }, [overlay.error, settings.error, catalog.error, assets.error, failed]);

  const select = (key: string) => {
    const next = catalog.data?.find((candidate) => candidate.key === key);
    const nextDraft = next && draftFromCatalog(next);
    setSelectedKey(key);
    setDraft(nextDraft);
    setSavedSnapshot(draftSnapshot(nextDraft));
    setEditing(undefined);
  };
  /** Selects another trigger, asking first when the draft has unsaved changes. */
  const requestSelect = (key: string) => {
    if (key === selectedKey) return;
    if (dirty) setPendingKey(key);
    else select(key);
  };

  // A link to a trigger selects it once the catalog is up to date, and leaves the address clean for the next one.
  const catalogReady = !!catalog.data && !catalog.isFetching;
  useEffect(() => {
    if (!linked || !catalogReady) return;
    const key = findLinkedTrigger(catalog.data ?? [], linked);
    void navigate({ to: '/channels/$channelId/overlay', params: { channelId: channel.id }, search: {}, replace: true }).then(() => {
      if (key && dirty) setPendingKey(key);
      else if (key) select(key);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs per link, not per change of the draft.
  }, [linked, catalogReady]);

  const loaded = !!catalog.data && !!settings.data;
  const hasAlerts = !!catalog.data?.some(({ configured }) => configured);
  // The first visit to an overlay without alerts starts the guide, unless it was skipped or finished before.
  const startsGuide = loaded && !hasAlerts && !cameForAlert;
  useEffect(() => {
    if (startsGuide && !guide.active) guide.begin();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the overlay loads: not again after it is closed.
  }, [startsGuide]);
  const showTest = () => {
    // An alert to test, unless the person is already editing one.
    const first = catalog.data?.find(({ configured }) => configured);
    if (first && !dirty && !draft?.elements.length) select(first.key);
    setCanvasTab('preview');
    setTesting(true);
  };
  const guideActive = guide.active && loaded;

  const patchElement = (index: number, changes: Partial<ElementDraft>) => setDraft((current) => current && ({
    ...current,
    elements: current.elements.map((element, position) => (position === index ? { ...element, ...changes } : element)),
  }));
  const setLayout = (index: number, layout: Layout) => setDraft((current) => current && ({
    ...current,
    elements: current.elements.map((element, position) => (position === index ? { ...element, config: { ...element.config, layout } } : element)),
  }));

  const addElement = (type: OverlayElementType) => {
    if (!draft || draft.elements.length >= MAX_ELEMENTS) return;
    const uid = newUid();
    // A visual box takes the natural size of its content the first time it loads.
    sizing.current.add(uid);
    setDraft({ ...draft, elements: [...draft.elements, { uid, type, durationSeconds: 10, delaySeconds: 0, config: initialConfig(type, width, height) }] });
    setEditing(draft.elements.length);
  };
  const duplicate = (index: number) => {
    const source = draft?.elements[index];
    if (!draft || !source || draft.elements.length >= MAX_ELEMENTS) return;
    const elements = [...draft.elements];
    elements.splice(index + 1, 0, duplicateElement(source));
    setDraft({ ...draft, elements });
    setEditing(index + 1);
  };
  const moveElement = (index: number, offset: number) => {
    const target = index + offset;
    if (!draft || target < 0 || target >= draft.elements.length) return;
    const elements = [...draft.elements];
    [elements[index], elements[target]] = [elements[target]!, elements[index]!];
    setDraft({ ...draft, elements });
    setEditing((current) => (current === index ? target : current === target ? index : current));
  };
  const removeElement = (index: number) => {
    if (!draft) return;
    setDraft({ ...draft, elements: draft.elements.filter((_, position) => position !== index) });
    setEditing((current) => (current === index ? undefined : current !== undefined && current > index ? current - 1 : current));
  };
  const attach = (index: number, asset: OverlayAsset) => {
    const element = draft?.elements[index];
    if (!element) return;
    if (isVisualAsset(asset)) sizing.current.add(element.uid);
    patchElement(index, {
      assetId: asset.id,
      config: {
        ...element.config,
        ...(isVisualAsset(asset) ? { layout: element.config.layout ?? defaultLayout(width, height) } : {}),
        ...(isAudibleAsset(asset) ? { volume: Number(element.config.volume ?? 100) } : {}),
      },
    });
  };
  const measured = (uid: string, naturalWidth: number, naturalHeight: number) => {
    if (!sizing.current.delete(uid)) return;
    const index = draft?.elements.findIndex((element) => element.uid === uid) ?? -1;
    if (index >= 0) setLayout(index, centeredLayout(width, height, naturalWidth, naturalHeight));
  };

  const save = () => draft && saveTrigger.mutate({ path: `${basePath}/triggers`, method: 'PUT', body: toTriggerInput(draft) }, {
    onSuccess: () => {
      setSavedSnapshot(draftSnapshot(draft));
      showToast({ tone: 'success', title: t('overlay.toast.elementsSaved') });
    },
    onError: failed,
  });
  /** The events with an alert, saved or being edited: the base alerts replace them only when asked to. */
  const takenEvents = new Set((catalog.data ?? []).flatMap(({ key, trigger, configured }) => (
    trigger.sourceType === 'eventsub' && (configured || (key === selectedKey && dirty)) ? [trigger.eventKey] : []
  )));
  const offersBaseAlerts = !!catalog.data && !BASE_ALERT_EVENTS.some((event) => takenEvents.has(event));
  /** One after another; when one fails, the ones before it stay and the dialog stays open to try again. */
  const saveBaseAlerts = async (triggers: OverlayTriggerInput[]) => {
    try {
      for (const trigger of triggers) {
        const { key, ...configured } = await saveTrigger.mutateAsync({ path: `${basePath}/triggers`, method: 'PUT', body: trigger });
        if (key !== selectedKey || !item) continue;
        // The editor shows the alert that replaced its own.
        const replaced = draftFromCatalog({ ...item, configured });
        setDraft(replaced);
        setSavedSnapshot(draftSnapshot(replaced));
        setEditing(undefined);
      }
      setBaseAlertsOpen(false);
      showToast({ tone: 'success', title: t('overlay.toast.baseAlertsSaved', { count: triggers.length }) });
    } catch (error) {
      failed(error);
    }
  };
  const remove = () => draft && item && removeTrigger.mutate({ path: `${basePath}/triggers/remove`, method: 'POST', body: { trigger: draft.trigger } }, {
    onSuccess: () => {
      const empty = draftFromCatalog({ ...item, configured: undefined });
      setDraft(empty);
      setSavedSnapshot(draftSnapshot(empty));
      setEditing(undefined);
      showToast({ tone: 'success', title: t('overlay.toast.configurationRemoved') });
    },
    onError: failed,
  });
  const saveSize = (size: OverlaySettings) => saveSettings.mutate({ path: `${basePath}/settings`, method: 'PUT', body: size }, {
    onSuccess: () => { setTypedSize(undefined); showToast({ tone: 'success', title: t('overlay.toast.settingsSaved') }); },
    onError: failed,
  });

  /** Shows the draft locally and sends it through the authenticated panel session to connected overlays. */
  const preview = async () => {
    if (!draft || !item || !url) return;
    // The alert must be seen without the guide over it.
    if (guideActive && testing) guide.complete();
    const message = buildPreviewMessage({ overlayUrl: url, channelLogin: channel.name, width, height, item, draft, assets: assetList });
    previewFrame.current?.contentWindow?.postMessage(message, new URL(url, window.location.href).origin);
    if (typeof BroadcastChannel !== 'undefined') {
      const overlays = new BroadcastChannel(PREVIEW_CHANNEL);
      overlays.postMessage(message);
      overlays.close();
    }
    const previewRequest = { type: message.type, config: message.config, event: message.event };
    try {
      await apiRequest(channelPath(channel.id, 'overlay', 'preview'), undefined, { method: 'POST', body: overlayPreviewSchema.parse(previewRequest) });
    } catch (error) {
      failed(error);
    }
  };

  return (
    <div data-testid="overlay-page" className="@container flex h-full min-h-0 flex-col gap-3">
      <PageHeader titleId={`${id}-title`} title={t('overlay.title')} description={t('overlay.description')} titleAside={connections && <ConnectionPill connected={connections.alerts}>{t(connections.alerts ? 'overlay.connection.titleOn' : 'overlay.connection.titleOff')}</ConnectionPill>} actions={<>
        <BaseAlertsDialog
          open={baseAlertsOpen} onOpenChange={setBaseAlertsOpen} ready={loaded} highlighted={offersBaseAlerts}
          canvas={saved} taken={takenEvents} pending={saveTrigger.isPending} onSave={(triggers) => void saveBaseAlerts(triggers)}
        />
        <BrowserSource
          channelId={channel.id} url={url} pending={overlay.isPending}
          onOpenChange={(open) => { setSourceOpen(open); if (!open && guideActive && hasAlerts) showTest(); }}
        />
        <GuideLink page="channel" section="overlay" />
        <RecipeLink group="overlay" />
      </>} />
      {offersBaseAlerts && loaded && !guideActive && <BaseAlertsNotice channelId={channel.id} onOpen={() => setBaseAlertsOpen(true)} />}
      <div data-testid="overlay-layout" className="grid min-h-0 min-w-0 flex-1 grid-rows-[minmax(0,1fr)] gap-3 @3xl:grid-cols-[minmax(15.6rem,19.2rem)_minmax(0,1fr)]">
        <div data-testid="overlay-trigger-column" className={cn('flex min-h-0 min-w-0 flex-col', item && '@max-3xl:hidden')}>
          <TriggerList id={id} items={catalog.data} pending={catalog.isPending} selectedKey={selectedKey} onSelect={requestSelect} />
        </div>
        <div
          data-testid="overlay-workspace"
          className={cn('flex min-h-0 min-w-0 flex-col gap-3 overflow-y-auto overscroll-contain pb-(--helper-space)', !item && '@max-3xl:hidden')}
        >
          <RecipeSpotlight group="overlay" topic="overlay" compact />
          {item && <Button variant="ghost" size="sm" className="w-fit @3xl:hidden" onClick={() => requestSelect('')}><BackIcon aria-hidden />{t('overlay.backToTriggers')}</Button>}
          <div data-testid="overlay-canvas-column" className="min-w-0 shrink-0">
            <OverlayCanvas
              id={id} width={width} height={height} saved={saved} savePending={settings.isPending || saveSettings.isPending}
              elements={draft?.elements ?? []} assets={assetList} assetUrl={assetUrl} editing={editing} highlighted={hovered}
              previewUrl={previewUrlOf(url)} canPreview={!!draft?.elements.length} previewFrame={previewFrame} tab={canvasTab} onTabChange={setCanvasTab}
              onSelectElement={setEditing} onLayoutChange={setLayout} onMeasured={measured}
              onSizeChange={setTypedSize} onSaveSize={saveSize} onPreview={preview}
              onPreviewUnavailable={() => showToast({ tone: 'error', title: t('overlay.toast.previewUnavailable') })}
            />
          </div>
          <div data-testid="overlay-elements-column" className="min-w-0 shrink-0">
            <TriggerEditor
              id={id} item={item} draft={draft} dirty={dirty} assets={assetList} assetUrl={assetUrl} width={width} height={height} editing={editing}
              savePending={saveTrigger.isPending} removePending={removeTrigger.isPending}
              onEdit={setEditing} onHover={setHovered} onChange={setDraft} onElementChange={patchElement}
              onTypeChange={(index) => { const uid = draft?.elements[index]?.uid; if (uid) sizing.current.add(uid); }}
              onAttach={attach} onAdd={addElement} onDuplicate={duplicate} onMove={moveElement} onRemoveElement={removeElement} onSave={save} onRemove={remove}
            />
          </div>
        </div>
      </div>
      <FirstCreateCoach
        resource="overlay" active={guideActive && !baseAlertsOpen && !sourceOpen} onClose={guide.dismiss} onFinish={guide.complete}
        controlled={{ step: !hasAlerts ? 0 : testing ? 2 : 1, onNext: hasAlerts ? showTest : () => setBaseAlertsOpen(true) }}
      />
      <Dialog.Root open={pendingKey !== undefined} onOpenChange={(open) => { if (!open) setPendingKey(undefined); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" />
          <Dialog.Content role="alertdialog" className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line bg-surface p-6 shadow-pop outline-none">
            <Dialog.Title className="m-0 text-base font-semibold text-fg">{t('overlay.discardTitle')}</Dialog.Title>
            <Dialog.Description className="mt-2 mb-0 text-sm text-fg-muted">{t('overlay.discardDescription')}</Dialog.Description>
            <div className="mt-6 flex justify-end gap-2">
              <Dialog.Close asChild><Button>{t('overlay.keepEditing')}</Button></Dialog.Close>
              <Button variant="dangerSolid" onClick={() => { const key = pendingKey ?? ''; setPendingKey(undefined); select(key); }}>{t('overlay.discard')}</Button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
};
