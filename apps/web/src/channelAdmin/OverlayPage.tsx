import {
  ArrowDown, ArrowUp, AudioLines, Check, Copy, Eye, EyeOff, FileCode2, Image, MonitorPlay, Plus, Trash2, Upload, Video,
} from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  overlayActionTypeSchema, overlayAssetSchema, overlayCatalogSchema, overlayEventSchema,
  overlaySettingsSchema,
  type OverlayEventInput,
} from '@runge-bot/contracts/overlay';
import { overlaySchema } from '@runge-bot/contracts/channels';
import type { z } from 'zod';
import { apiUpload } from '../api/apiClient';
import { channelResourceKey } from '../api/keys';
import { useCurrentChannel } from '../channel/currentChannel';
import { channelPath, useChannelQuery, useChannelWrite } from '../content/resources';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { ConfirmButton } from '../ui/ConfirmButton';
import { Checkbox, Field, Input } from '../ui/form';
import { PageHeader } from '../ui/layout';
import { Alert, ErrorMessage, Success } from '../ui/messages';
import { FormSkeleton } from '../ui/Skeleton';
import { GuideLink } from '../docs/GuideLink';

type Trigger = z.infer<typeof overlayCatalogSchema>[number];
type ActionDraft = OverlayEventInput['actions'][number];
type Asset = z.infer<typeof overlayAssetSchema>;
type ActionType = z.infer<typeof overlayActionTypeSchema>;
type Filter = 'all' | 'configured' | 'unconfigured';
type ActionLayout = { x: number; y: number; width: number; height: number };
type LayoutInteraction = { position: number; mode: 'move' | 'resize'; startX: number; startY: number; layout: ActionLayout };

const defaultLayout = (width: number, height: number): ActionLayout => {
  const boxWidth = Math.round(width / 4);
  const boxHeight = Math.round(height / 4);
  return { x: Math.round((width - boxWidth) / 2), y: Math.round((height - boxHeight) / 2), width: boxWidth, height: boxHeight };
};

const actionLayout = (config: Record<string, unknown>, width: number, height: number): ActionLayout => {
  const layout = config.layout;
  if (layout && typeof layout === 'object') {
    const value = layout as Partial<ActionLayout>;
    if ([value.x, value.y, value.width, value.height].every((part) => typeof part === 'number' && Number.isFinite(part))) {
      const boxWidth = Math.round(Math.max(48, Math.min(width, value.width as number)));
      const boxHeight = Math.round(Math.max(48, Math.min(height, value.height as number)));
      return {
        x: Math.round(Math.max(0, Math.min(width - boxWidth, value.x as number))),
        y: Math.round(Math.max(0, Math.min(height - boxHeight, value.y as number))),
        width: boxWidth,
        height: boxHeight,
      };
    }
  }
  return defaultLayout(width, height);
};

const triggerId = (trigger: Pick<Trigger, 'source' | 'eventKey'>): string => `${trigger.source}:${trigger.eventKey}`;

const roleFor = (mediaType: string): ActionDraft['assets'][number]['role'] => {
  if (mediaType.startsWith('image/')) return 'image';
  if (mediaType.startsWith('audio/')) return 'audio';
  if (mediaType.startsWith('video/')) return 'video';
  if (mediaType === 'text/html') return 'html';
  if (mediaType === 'text/css') return 'css';
  if (mediaType === 'text/javascript') return 'javascript';
  return 'resource';
};

const actionIcon = (type: ActionType) => {
  if (type === 'html') return <FileCode2 aria-hidden />;
  if (type === 'iframe') return <MonitorPlay aria-hidden />;
  return <Image aria-hidden />;
};

/** Broadcaster-only overlay settings and the catalogue of every bot trigger. */
export const OverlayPage = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const queryClient = useQueryClient();
  const id = useId();
  const basePath = channelPath(channel.id, 'overlay');
  const overlay = useChannelQuery(channel.id, 'overlay', channelPath(channel.id, 'overlay'), overlaySchema);
  const settings = useChannelQuery(channel.id, 'overlay', `${basePath}/settings`, overlaySettingsSchema);
  const catalog = useChannelQuery(channel.id, 'overlay', `${basePath}/catalog`, overlayCatalogSchema);
  const assets = useChannelQuery(channel.id, 'overlay', `${basePath}/assets`, overlayAssetSchema.array());
  const saveSettings = useChannelWrite(channel.id, 'overlay', overlaySettingsSchema);
  const saveEvent = useChannelWrite(channel.id, 'overlay', overlayEventSchema);
  const regenerate = useChannelWrite(channel.id, 'overlay');
  const removeEvent = useChannelWrite(channel.id, 'overlay');
  const removeAsset = useChannelWrite(channel.id, 'overlay');
  const [visible, setVisible] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [copyFailed, setCopyFailed] = useState(false);
  const [selectedId, setSelectedId] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState<OverlayEventInput>();
  const [width, setWidth] = useState(1920);
  const [height, setHeight] = useState(1080);
  const [assetForAction, setAssetForAction] = useState<Record<number, string>>({});
  const [uploadError, setUploadError] = useState<string>();
  const canvasRef = useRef<HTMLDivElement>(null);
  const layoutInteraction = useRef<LayoutInteraction | undefined>(undefined);
  const url = overlay.data?.url;

  const upload = useMutation({
    mutationFn: (file: File) => apiUpload(channelPath(channel.id, 'overlay', 'assets'), file, overlayAssetSchema),
    onSuccess: () => {
      setUploadError(undefined);
      void queryClient.invalidateQueries({ queryKey: channelResourceKey(channel.id, 'overlay') });
      setNotice(t('overlay.uploaded'));
    },
    onError: (error) => setUploadError(error.message),
  });

  // Initialize editable controls when the server settings finish loading or change.
  useEffect(() => {
    if (settings.data) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setWidth(settings.data.width);
      setHeight(settings.data.height);
    }
  }, [settings.data]);

  const triggers = catalog.data ?? [];
  const selected = triggers.find((trigger) => triggerId(trigger) === selectedId) ?? triggers[0];
  // The editor draft tracks the selected catalog item and is intentionally reset on selection changes.
  useEffect(() => {
    if (!selected) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDraft(undefined);
      return;
    }
    setDraft({
      source: selected.source,
      eventKey: selected.eventKey,
      enabled: selected.enabled ?? true,
      actions: selected.actions?.map((action) => ({
        position: action.position,
        type: action.type,
        durationSeconds: action.durationSeconds,
        config: { ...action.config, layout: actionLayout(action.config, settings.data?.width ?? 1920, settings.data?.height ?? 1080) },
        assets: action.assets.map(({ id: assetId, position, role }) => ({ assetId, position, role })),
      })) ?? [],
    });
    setAssetForAction({});
  }, [selected, settings.data?.width, settings.data?.height]);

  const filteredTriggers = useMemo(() => (catalog.data ?? []).filter((trigger) => {
    if (filter === 'configured' && !trigger.configured) return false;
    if (filter === 'unconfigured' && trigger.configured) return false;
    const text = `${trigger.label} ${trigger.eventKey} ${trigger.description ?? ''}`.toLowerCase();
    return text.includes(search.trim().toLowerCase());
  }), [catalog.data, filter, search]);

  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopyFailed(false);
      setNotice(t('overlay.copied'));
    } catch {
      setNotice(undefined);
      setCopyFailed(true);
    }
  };

  const patchAction = (position: number, changes: Partial<ActionDraft>) => {
    setDraft((current) => current && ({
      ...current,
      actions: current.actions.map((action) => action.position === position ? { ...action, ...changes } : action),
    }));
  };

  const updateActionLayout = (position: number, layout: ActionLayout) => {
    const action = draft?.actions.find((item) => item.position === position);
    if (action) patchAction(position, { config: { ...action.config, layout } });
  };

  const beginLayoutInteraction = (event: ReactPointerEvent<HTMLElement>, position: number, mode: LayoutInteraction['mode']) => {
    if (event.button !== 0) return;
    const action = draft?.actions.find((item) => item.position === position);
    if (!action) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    layoutInteraction.current = {
      position, mode, startX: event.clientX, startY: event.clientY,
      layout: actionLayout(action.config, width, height),
    };
  };

  const moveLayoutInteraction = (event: ReactPointerEvent<HTMLDivElement>) => {
    const interaction = layoutInteraction.current;
    const bounds = canvasRef.current?.getBoundingClientRect();
    if (!interaction || !bounds || bounds.width === 0 || bounds.height === 0) return;
    const dx = (event.clientX - interaction.startX) * (width / bounds.width);
    const dy = (event.clientY - interaction.startY) * (height / bounds.height);
    const initial = interaction.layout;
    const next = interaction.mode === 'move'
      ? { ...initial, x: Math.round(Math.max(0, Math.min(width - initial.width, initial.x + dx))), y: Math.round(Math.max(0, Math.min(height - initial.height, initial.y + dy))) }
      : { ...initial, width: Math.round(Math.max(48, Math.min(width - initial.x, initial.width + dx))), height: Math.round(Math.max(48, Math.min(height - initial.y, initial.height + dy))) };
    updateActionLayout(interaction.position, next);
  };

  const endLayoutInteraction = () => { layoutInteraction.current = undefined; };

  const moveAction = (position: number, offset: number) => {
    setDraft((current) => {
      if (!current) return current;
      const target = position + offset;
      if (target < 0 || target >= current.actions.length) return current;
      const actions = [...current.actions];
      [actions[position], actions[target]] = [actions[target], actions[position]];
      return { ...current, actions: actions.map((action, index) => ({ ...action, position: index })) };
    });
  };

  const addAssetToAction = (position: number) => {
    const assetId = Number(assetForAction[position]);
    const asset = assets.data?.find((item) => item.id === assetId);
    const action = draft?.actions.find((item) => item.position === position);
    if (!asset || !action) return;
    patchAction(position, { assets: [...action.assets, { assetId, position: action.assets.length, role: roleFor(asset.mediaType) }] });
  };

  const removeActionAsset = (position: number, assetIndex: number) => {
    const action = draft?.actions.find((item) => item.position === position);
    if (!action) return;
    patchAction(position, { assets: action.assets.filter((_, index) => index !== assetIndex).map((asset, index) => ({ ...asset, position: index })) });
  };

  const groups: Array<{ source: Trigger['source']; title: string }> = [
    { source: 'command', title: t('overlay.commands') },
    { source: 'eventsub', title: t('overlay.twitchEvents') },
    { source: 'powerup', title: t('overlay.rewards') },
  ];
  const selectedAction = draft?.actions[0];
  const selectedActionAsset = selectedAction?.assets.map((ref) => assets.data?.find((asset) => asset.id === ref.assetId)).find(Boolean);

  return (
    <>
      <PageHeader titleId={`${id}-title`} title={t('overlay.title')} description={t('overlay.description')} actions={<GuideLink page="channel" section="overlay" />} />
      <div className="flex flex-col gap-5">
        <Card aria-labelledby={`${id}-source-title`} className="max-w-4xl">
          <CardHeader
            id={`${id}-source-title`}
            title={t('overlay.sourceTitle')}
            icon={<MonitorPlay aria-hidden />}
            description={t('overlay.sourceDescription')}
          />
          {overlay.isPending && <FormSkeleton fields={1} />}
          <ErrorMessage error={overlay.error} />
          {url && (
            <>
              <Field label={t('overlay.url')} htmlFor={`${id}-url`}>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input id={`${id}-url`} className="font-mono text-[13px]" type={visible ? 'text' : 'password'} value={url} readOnly onFocus={(event) => event.target.select()} />
                  <div className="flex gap-2">
                    <Button onClick={() => setVisible(!visible)} aria-pressed={visible}>
                      {visible ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
                      {visible ? t('overlay.hide') : t('overlay.show')}
                    </Button>
                    <Button variant="primary" onClick={() => void copy()}><Copy aria-hidden />{t('overlay.copy')}</Button>
                  </div>
                </div>
              </Field>
              {copyFailed && <Alert>{t('overlay.copyFailed')}</Alert>}
              {notice && <Success>{notice}</Success>}
              <ErrorMessage error={regenerate.error} />
              <div className="flex flex-col gap-2 border-t border-line pt-4">
                <p className="m-0 text-sm text-fg-muted">{t('overlay.leaked')}</p>
                <div>
                  <ConfirmButton
                    size="md" icon={false} label={t('overlay.regenerateLabel')} question={t('overlay.regenerateQuestion')}
                    pending={regenerate.isPending}
                    onConfirm={() => {
                      setNotice(undefined);
                      setCopyFailed(false);
                      regenerate.mutate(
                        { path: channelPath(channel.id, 'overlay', 'token'), method: 'POST' },
                        { onSuccess: () => setNotice(t('overlay.regenerated')) },
                      );
                    }}
                  >{t('overlay.regenerate')}</ConfirmButton>
                </div>
              </div>
            </>
          )}
        </Card>

        <Card aria-labelledby={`${id}-canvas-title`} className="max-w-4xl">
          <CardHeader id={`${id}-canvas-title`} title={t('overlay.canvasTitle')} icon={<MonitorPlay aria-hidden />} description={t('overlay.canvasDescription')} />
          {settings.isPending ? <FormSkeleton fields={2} /> : (
            <>
              <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                <Field label={t('overlay.width')} htmlFor={`${id}-width`}>
                  <Input id={`${id}-width`} type="number" min={320} max={7680} value={width} onChange={(event) => setWidth(Number(event.target.value))} />
                </Field>
                <Field label={t('overlay.height')} htmlFor={`${id}-height`}>
                  <Input id={`${id}-height`} type="number" min={240} max={4320} value={height} onChange={(event) => setHeight(Number(event.target.value))} />
                </Field>
                <Button
                  variant="primary"
                  disabled={saveSettings.isPending || !Number.isInteger(width) || !Number.isInteger(height)}
                  onClick={() => saveSettings.mutate({ path: `${basePath}/settings`, method: 'PUT', body: { width, height } }, { onSuccess: () => setNotice(t('overlay.settingsSaved')) })}
                >{t('overlay.saveCanvas')}</Button>
              </div>
              <ErrorMessage error={settings.error ?? saveSettings.error} />
              <div className="mx-auto mt-2 flex aspect-video w-full max-w-2xl items-center justify-center overflow-hidden rounded-xl border border-line-strong bg-[#10131a] p-3">
                <div className="flex max-h-full max-w-full items-center justify-center rounded-md border border-dashed border-white/25 text-center text-xs text-white/70" style={{ aspectRatio: `${Math.max(1, width)}/${Math.max(1, height)}`, height: '100%', width: '100%' }}>
                  {t('overlay.previewCanvas', { width, height })}
                </div>
              </div>
            </>
          )}
        </Card>

        <div className="grid min-w-0 gap-5 xl:grid-cols-[minmax(17rem,0.8fr)_minmax(0,1.7fr)]">
          <Card aria-labelledby={`${id}-triggers-title`} className="min-w-0">
            <CardHeader id={`${id}-triggers-title`} title={t('overlay.triggersTitle')} icon={<Check aria-hidden />} description={t('overlay.triggersDescription')} />
            <Field label={t('overlay.search')} htmlFor={`${id}-search`}>
              <Input id={`${id}-search`} value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t('overlay.searchPlaceholder')} />
            </Field>
            <div className="flex flex-wrap gap-2" aria-label={t('overlay.filter')}>
              {(['all', 'configured', 'unconfigured'] as const).map((option) => (
                <Button key={option} size="sm" variant={filter === option ? 'primary' : 'secondary'} aria-pressed={filter === option} onClick={() => setFilter(option)}>
                  {t(`overlay.filters.${option}`)}
                </Button>
              ))}
            </div>
            {catalog.isPending && <FormSkeleton fields={4} />}
            <ErrorMessage error={catalog.error} />
            {catalog.data && groups.map((group) => {
              const items = filteredTriggers.filter((trigger) => trigger.source === group.source);
              if (!items.length) return null;
              return (
                <section key={group.source} aria-label={group.title} className="flex flex-col gap-1.5">
                  <h3 className="m-0 px-1 text-xs font-semibold tracking-wide text-fg-muted uppercase">{group.title} <span>({items.length})</span></h3>
                  <div className="flex max-h-[24rem] flex-col gap-1 overflow-y-auto pr-1">
                    {items.map((trigger) => {
                      const active = triggerId(trigger) === selectedId;
                      return (
                        <button
                          key={triggerId(trigger)}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setSelectedId(triggerId(trigger))}
                          className={`flex min-h-11 items-center justify-between gap-3 rounded-lg border px-3 text-left text-sm transition-colors ${active ? 'border-accent/60 bg-accent-soft text-fg' : 'border-transparent text-fg-soft hover:border-line hover:bg-raised'}`}
                        >
                          <span className="min-w-0 truncate">{trigger.label}</span>
                          <span className={`shrink-0 text-xs ${trigger.configured ? 'text-accent' : 'text-fg-muted'}`}>
                            {trigger.configured ? t('overlay.actionCount', { count: trigger.actions?.length ?? 0 }) : t('overlay.notConfigured')}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
            {catalog.data && filteredTriggers.length === 0 && <p className="m-0 text-sm text-fg-muted">{t('overlay.noMatches')}</p>}
          </Card>

          <div className="flex min-w-0 flex-col gap-5">
            <Card aria-labelledby={`${id}-editor-title`}>
              <CardHeader
                id={`${id}-editor-title`}
                title={selected?.label ?? t('overlay.editorTitle')}
                icon={<MonitorPlay aria-hidden />}
                description={selected?.description ?? t('overlay.editorDescription')}
                actions={selected && <span className="rounded-full bg-raised px-2.5 py-1 text-xs text-fg-muted">{t(`overlay.sources.${selected.source}`)}</span>}
              />
              {selected && draft && (
                <>
                  <Checkbox checked={draft.enabled} onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })}>{t('overlay.enabled')}</Checkbox>
                  <ErrorMessage error={saveEvent.error} />
                  <div className="flex flex-col gap-4">
                    {draft.actions.map((action, index) => (
                      <section key={action.position} className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-bg/50 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-sm font-semibold text-fg">{actionIcon(action.type)}{t('overlay.actionNumber', { number: index + 1 })}</div>
                          <div className="flex gap-1">
                            <Button size="iconSm" aria-label={t('overlay.moveUp')} disabled={index === 0} onClick={() => moveAction(index, -1)}><ArrowUp aria-hidden /></Button>
                            <Button size="iconSm" aria-label={t('overlay.moveDown')} disabled={index === draft.actions.length - 1} onClick={() => moveAction(index, 1)}><ArrowDown aria-hidden /></Button>
                            <Button size="iconSm" variant="danger" aria-label={t('overlay.removeAction')} onClick={() => setDraft({ ...draft, actions: draft.actions.filter((item) => item.position !== action.position).map((item, position) => ({ ...item, position })) })}><Trash2 aria-hidden /></Button>
                          </div>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_8rem]">
                          <Field label={t('overlay.actionType')} htmlFor={`${id}-action-type-${action.position}`}>
                            <select id={`${id}-action-type-${action.position}`} className="h-10 w-full rounded-lg border border-line-strong bg-bg px-3 text-sm text-fg" value={action.type} onChange={(event) => patchAction(action.position, { type: event.target.value as ActionType })}>
                              <option value="media">{t('overlay.types.media')}</option>
                              <option value="html">{t('overlay.types.html')}</option>
                              <option value="iframe">{t('overlay.types.iframe')}</option>
                            </select>
                          </Field>
                          <Field label={t('overlay.duration')} htmlFor={`${id}-duration-${action.position}`} hint={t('overlay.durationHint')}>
                            <Input id={`${id}-duration-${action.position}`} type="number" min={1} max={3600} value={action.durationSeconds} onChange={(event) => patchAction(action.position, { durationSeconds: Number(event.target.value) })} />
                          </Field>
                        </div>
                        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                          {(['x', 'y', 'width', 'height'] as const).map((key) => (
                            <Field key={key} label={t(`overlay.layout.${key}`)} htmlFor={`${id}-layout-${action.position}-${key}`}>
                              <Input id={`${id}-layout-${action.position}-${key}`} type="number" min={key === 'width' || key === 'height' ? 48 : 0} max={key === 'x' ? Math.max(0, width - actionLayout(action.config, width, height).width) : key === 'y' ? Math.max(0, height - actionLayout(action.config, width, height).height) : key === 'width' ? width - actionLayout(action.config, width, height).x : height - actionLayout(action.config, width, height).y} value={actionLayout(action.config, width, height)[key]} onChange={(event) => updateActionLayout(action.position, { ...actionLayout(action.config, width, height), [key]: Number(event.target.value) })} />
                            </Field>
                          ))}
                        </div>

                        {action.type === 'iframe' ? (
                          <Field label={t('overlay.iframeUrl')} htmlFor={`${id}-iframe-url-${action.position}`} hint={t('overlay.iframeHint')}>
                            <Input id={`${id}-iframe-url-${action.position}`} type="url" inputMode="url" placeholder="https://example.com/overlay" value={String(action.config.url ?? '')} onChange={(event) => patchAction(action.position, { config: { ...action.config, url: event.target.value } })} />
                          </Field>
                        ) : (
                          <div className="flex flex-col gap-2">
                            <Field label={t('overlay.attachAsset')}>
                              <div className="flex flex-col gap-2 sm:flex-row">
                                <select
                                  className="h-10 min-w-0 flex-1 rounded-lg border border-line-strong bg-bg px-3 text-sm text-fg"
                                  aria-label={t('overlay.attachAsset')}
                                  value={assetForAction[action.position] ?? ''}
                                  onChange={(event) => setAssetForAction((current) => ({ ...current, [action.position]: event.target.value }))}
                                >
                                  <option value="">{t('overlay.chooseAsset')}</option>
                                  {(assets.data ?? []).map((asset) => <option key={asset.id} value={asset.id}>{asset.originalName} · {asset.mediaType}</option>)}
                                </select>
                                <Button disabled={!assetForAction[action.position]} onClick={() => addAssetToAction(action.position)}><Plus aria-hidden />{t('overlay.attach')}</Button>
                              </div>
                            </Field>
                            {action.assets.length > 0 ? (
                              <ul className="m-0 flex flex-col gap-1.5 p-0">
                                {action.assets.map((assetRef, assetIndex) => {
                                  const asset = assets.data?.find((item) => item.id === assetRef.assetId);
                                  return (
                                    <li key={`${assetRef.assetId}-${assetIndex}`} className="flex min-w-0 items-center justify-between gap-2 rounded-lg bg-raised px-3 py-2 text-xs">
                                      <span className="flex min-w-0 items-center gap-2 truncate text-fg-soft">
                                        {assetRef.role === 'audio' ? <AudioLines aria-hidden /> : assetRef.role === 'video' ? <Video aria-hidden /> : <Image aria-hidden />}
                                        <span className="truncate">{asset?.originalName ?? t('overlay.missingAsset', { id: assetRef.assetId })}</span>
                                        <span className="shrink-0 text-fg-muted">{t(`overlay.roles.${assetRef.role}`)}</span>
                                      </span>
                                      <Button size="iconSm" variant="ghost" aria-label={t('overlay.removeAsset')} onClick={() => removeActionAsset(action.position, assetIndex)}><Trash2 aria-hidden /></Button>
                                    </li>
                                  );
                                })}
                              </ul>
                            ) : <p className="m-0 text-xs text-fg-muted">{action.type === 'html' ? t('overlay.htmlNeedsFile') : t('overlay.mediaNeedsFile')}</p>}
                          </div>
                        )}
                      </section>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
                    <Button disabled={draft.actions.length >= 20} onClick={() => setDraft({
                      ...draft,
                      actions: [...draft.actions, { position: draft.actions.length, type: 'media', durationSeconds: 10, config: { layout: defaultLayout(width, height) }, assets: [] }],
                    })}><Plus aria-hidden />{t('overlay.addAction')}</Button>
                    <Button
                      variant="primary"
                      disabled={saveEvent.isPending || draft.actions.some((action) => !Number.isInteger(action.durationSeconds) || action.durationSeconds < 1 || action.durationSeconds > 3600)}
                      onClick={() => saveEvent.mutate({ path: `${basePath}/events`, method: 'PUT', body: draft }, { onSuccess: () => setNotice(t('overlay.eventSaved')) })}
                    >{t('overlay.saveActions')}</Button>
                  </div>
                  {selected.configured && (
                    <ConfirmButton
                      size="sm" icon={false} label={t('overlay.removeConfiguration')}
                      question={t('overlay.removeQuestion', { event: selected.label })} pending={removeEvent.isPending}
                      onConfirm={() => removeEvent.mutate({ path: `${basePath}/events/remove`, method: 'POST', body: { source: selected.source, eventKey: selected.eventKey } }, { onSuccess: () => setNotice(t('overlay.removed')) })}
                    >{t('overlay.removeConfiguration')}</ConfirmButton>
                  )}
                  <ErrorMessage error={removeEvent.error} />
                </>
              )}
            </Card>

            <Card aria-labelledby={`${id}-layout-title`}>
              <CardHeader id={`${id}-layout-title`} title={t('overlay.layout.title')} icon={<MonitorPlay aria-hidden />} description={t('overlay.layout.description', { width, height })} />
              <div
                ref={canvasRef}
                className="relative mx-auto w-full max-w-3xl touch-none overflow-hidden rounded-xl border border-line-strong bg-[#11141c]"
                style={{ aspectRatio: `${Math.max(1, width)} / ${Math.max(1, height)}` }}
                onPointerMove={moveLayoutInteraction}
                onPointerUp={endLayoutInteraction}
                onPointerCancel={endLayoutInteraction}
              >
                {draft?.actions.map((action, index) => {
                  const layout = actionLayout(action.config, width, height);
                  const asset = action.assets.map((ref) => assets.data?.find((item) => item.id === ref.assetId)).find(Boolean);
                  return (
                    <button
                      key={action.position}
                      type="button"
                      aria-label={t('overlay.layout.action', { number: index + 1 })}
                      onPointerDown={(event) => beginLayoutInteraction(event, action.position, 'move')}
                      className="absolute flex cursor-move select-none items-center justify-center overflow-hidden border-2 border-accent bg-accent/20 text-center text-xs font-semibold text-white shadow-lg"
                      style={{ left: `${layout.x / width * 100}%`, top: `${layout.y / height * 100}%`, width: `${layout.width / width * 100}%`, height: `${layout.height / height * 100}%`, zIndex: index + 1 }}
                    >
                      {asset?.mediaType.startsWith('image/') ? <img src={asset.url} alt="" draggable={false} className="pointer-events-none size-full object-contain" /> : (
                        <span className="pointer-events-none px-1">{action.type === 'iframe' ? 'WEB' : action.type === 'html' ? 'HTML' : asset?.originalName ?? t('overlay.layout.action', { number: index + 1 })}</span>
                      )}
                      <span
                        aria-hidden="true"
                        onPointerDown={(event) => { event.stopPropagation(); beginLayoutInteraction(event, action.position, 'resize'); }}
                        className="absolute right-0 bottom-0 size-4 cursor-nwse-resize border-t-2 border-l-2 border-white bg-accent"
                      />
                    </button>
                  );
                })}
                {draft?.actions.length === 0 && <p className="absolute inset-0 m-auto flex items-center justify-center text-center text-xs text-white/60">{t('overlay.layout.empty')}</p>}
              </div>
            </Card>

            <Card aria-labelledby={`${id}-preview-title`}>
              <CardHeader id={`${id}-preview-title`} title={t('overlay.previewTitle')} icon={<MonitorPlay aria-hidden />} description={t('overlay.previewDescription')} />
              <div className="mx-auto flex aspect-video w-full max-w-2xl items-center justify-center overflow-hidden rounded-xl border border-line-strong bg-[#10131a]">
                {selectedAction?.type === 'iframe' && typeof selectedAction.config.url === 'string' ? (
                  <iframe title={t('overlay.iframePreview')} src={selectedAction.config.url} allow="autoplay; fullscreen; clipboard-read; clipboard-write" referrerPolicy="no-referrer" className="size-full border-0" />
                ) : selectedActionAsset?.mediaType.startsWith('image/') ? (
                  <img src={selectedActionAsset.url} alt={selectedActionAsset.originalName} className="max-h-full max-w-full object-contain" />
                ) : selectedActionAsset?.mediaType.startsWith('video/') ? (
                  <video src={selectedActionAsset.url} controls muted className="max-h-full max-w-full" />
                ) : selectedAction?.type === 'html' && selectedActionAsset?.mediaType === 'text/html' ? (
                  <iframe title={t('overlay.htmlPreview')} src={selectedActionAsset.url} sandbox="allow-scripts" referrerPolicy="no-referrer" className="size-full border-0" />
                ) : <p className="m-4 text-center text-sm text-white/60">{t('overlay.previewEmpty')}</p>}
              </div>
              {selectedAction && <p className="m-0 text-xs text-fg-muted">{t('overlay.previewDuration', { duration: selectedAction.durationSeconds })}</p>}
            </Card>

            <Card aria-labelledby={`${id}-assets-title`}>
              <CardHeader id={`${id}-assets-title`} title={t('overlay.assetsTitle')} icon={<Upload aria-hidden />} description={t('overlay.assetsDescription')} />
              <Field label={t('overlay.uploadFiles')} htmlFor={`${id}-files`} hint={t('overlay.uploadHint')}>
                <Input
                  id={`${id}-files`}
                  type="file"
                  multiple
                  accept=".png,.gif,.jpg,.jpeg,.mp3,.wav,.ogg,.aac,.m4a,.mp4,.webm,.html,.css,.js"
                  disabled={upload.isPending}
                  className="h-auto py-2 file:mr-3 file:rounded-md file:border-0 file:bg-accent-soft file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-accent"
                  onChange={(event) => {
                    for (const file of Array.from(event.target.files ?? [])) upload.mutate(file);
                    event.target.value = '';
                  }}
                />
              </Field>
              {uploadError && <Alert>{uploadError}</Alert>}
              {assets.isPending ? <FormSkeleton fields={2} /> : <ErrorMessage error={assets.error} />}
              <ul className="m-0 flex max-h-72 flex-col gap-2 overflow-y-auto p-0">
                {(assets.data ?? []).map((asset: Asset) => (
                  <li key={asset.id} className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-line bg-bg/50 px-3 py-2">
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-sm text-fg">{asset.originalName}</span>
                      <span className="text-xs text-fg-muted">{asset.mediaType} · {(asset.sizeBytes / 1024 / 1024).toFixed(1)} MB</span>
                    </div>
                    <ConfirmButton
                      iconOnly label={t('overlay.deleteAssetLabel', { name: asset.originalName })}
                      question={t('overlay.deleteAssetQuestion', { name: asset.originalName })} pending={removeAsset.isPending}
                      onConfirm={() => removeAsset.mutate({ path: `${basePath}/assets/${asset.id}`, method: 'DELETE' }, { onSuccess: () => setNotice(t('overlay.assetDeleted')) })}
                    />
                  </li>
                ))}
                {assets.data?.length === 0 && <li className="list-none text-sm text-fg-muted">{t('overlay.noAssets')}</li>}
              </ul>
            </Card>
          </div>
        </div>
      </div>
    </>
  );
};
