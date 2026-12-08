import type {
  OverlayAsset, OverlayCatalogItem, OverlayElementType, OverlayTriggerInput, OverlayTriggerRef,
} from '@runge-bot/contracts/overlay';
import i18n from '../../i18n';
import { eventLabel } from '../events/events';

/** The editor's state of the overlay: what the panel shows and changes before saving. */

export type Layout = { x: number; y: number; width: number; height: number };

/** An element being edited: `uid` keys it in React while it moves; its index is its position. */
export interface ElementDraft {
  uid: string;
  type: OverlayElementType;
  durationSeconds: number;
  delaySeconds: number;
  config: Record<string, unknown>;
  assetId?: number;
}

export interface TriggerDraft {
  trigger: OverlayTriggerRef;
  enabled: boolean;
  elements: ElementDraft[];
}

export const DEFAULT_CANVAS = { width: 1920, height: 1080 };
export const MAX_ELEMENTS = 400;
export const MAX_SECONDS = 3600;
export const MAX_TEXT_LENGTH = 2000;
const MIN_BOX = 48;

let lastUid = 0;
export const newUid = (): string => `element-${++lastUid}`;

const clamp = (value: number, min: number, max: number) => Math.round(Math.max(min, Math.min(max, value)));

export const defaultLayout = (width: number, height: number): Layout => centeredLayout(width, height, width / 4, height / 4);

export const centeredLayout = (width: number, height: number, boxWidth: number, boxHeight: number): Layout => {
  const w = clamp(boxWidth, MIN_BOX, width);
  const h = clamp(boxHeight, MIN_BOX, height);
  return { x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), width: w, height: h };
};

/** The element's box inside the canvas: its saved layout clamped, or centered when it has none. */
export const elementLayout = (config: Record<string, unknown>, width: number, height: number): Layout => {
  const layout = config.layout as Partial<Layout> | undefined;
  const parts = layout && typeof layout === 'object' ? [layout.x, layout.y, layout.width, layout.height] : [];
  if (parts.length !== 4 || !parts.every((part) => typeof part === 'number' && Number.isFinite(part))) return defaultLayout(width, height);
  const w = clamp(layout!.width!, MIN_BOX, width);
  const h = clamp(layout!.height!, MIN_BOX, height);
  return { x: clamp(layout!.x!, 0, width - w), y: clamp(layout!.y!, 0, height - h), width: w, height: h };
};

export const moveLayout = (layout: Layout, dx: number, dy: number, width: number, height: number): Layout => ({
  ...layout, x: clamp(layout.x + dx, 0, width - layout.width), y: clamp(layout.y + dy, 0, height - layout.height),
});

export const resizeLayout = (layout: Layout, dx: number, dy: number, width: number, height: number): Layout => ({
  ...layout, width: clamp(layout.width + dx, MIN_BOX, width - layout.x), height: clamp(layout.height + dy, MIN_BOX, height - layout.y),
});

export const alignLayout = (layout: Layout, axis: 'horizontal' | 'vertical', place: 'start' | 'center' | 'end', width: number, height: number): Layout => {
  const room = axis === 'horizontal' ? width - layout.width : height - layout.height;
  const offset = place === 'start' ? 0 : place === 'center' ? Math.round(room / 2) : room;
  return axis === 'horizontal' ? { ...layout, x: offset } : { ...layout, y: offset };
};

export const isVisualAsset = (asset: OverlayAsset | undefined) => !!asset && /^(image|video)\//.test(asset.mediaType);
export const isAudibleAsset = (asset: OverlayAsset | undefined) => !!asset && /^(audio|video)\//.test(asset.mediaType);

export const isTemplateUrl = (url: unknown): url is string => typeof url === 'string' && (url.startsWith('https://') || url.startsWith('{'));

/** Whether the element shows a box on the canvas (sound and hidden text do not). */
export const hasCanvasBox = (element: ElementDraft, asset: OverlayAsset | undefined): boolean => {
  switch (element.type) {
  case 'media': return isVisualAsset(asset);
  case 'iframe': return isTemplateUrl(element.config.url);
  case 'text': return element.config.visible !== false;
  default: return true;
  }
};

const isWholeBetween = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;

/** The browser's check before saving; the server validates the same rules again. */
export const isElementReady = (element: ElementDraft): boolean => {
  if (!isWholeBetween(element.durationSeconds, 1, MAX_SECONDS) || !isWholeBetween(element.delaySeconds, 0, MAX_SECONDS)) return false;
  const { config } = element;
  switch (element.type) {
  case 'media': return element.assetId !== undefined;
  case 'html': return ['html', 'css', 'js'].every((key) => typeof config[key] === 'string');
  case 'iframe': return isTemplateUrl(config.url);
  case 'text': return typeof config.text === 'string' && config.text.trim().length > 0 && config.text.length <= MAX_TEXT_LENGTH;
  }
};

export const sourceOf = (item: OverlayCatalogItem) => item.trigger.sourceType;

export const triggerLabel = (item: OverlayCatalogItem): string => (
  item.trigger.sourceType === 'eventsub' ? eventLabel('eventsub', item.trigger.eventKey) : item.label
);

export const draftFromCatalog = (item: OverlayCatalogItem): TriggerDraft => ({
  trigger: item.trigger,
  enabled: item.configured?.enabled ?? true,
  elements: (item.configured?.elements ?? []).map((element) => ({
    uid: newUid(),
    type: element.type,
    durationSeconds: element.durationSeconds,
    delaySeconds: element.delaySeconds,
    config: element.config,
    ...(element.asset ? { assetId: element.asset.id } : {}),
  })),
});

export const toTriggerInput = (draft: TriggerDraft): OverlayTriggerInput => ({
  trigger: draft.trigger,
  enabled: draft.enabled,
  elements: draft.elements.map((element) => ({
    type: element.type,
    durationSeconds: element.durationSeconds,
    delaySeconds: element.delaySeconds,
    config: element.config,
    ...(element.assetId === undefined ? {} : { assetId: element.assetId }),
  })),
});

/** The config a new element of that type starts with. */
export const initialConfig = (type: OverlayElementType, width: number, height: number): Record<string, unknown> => {
  switch (type) {
  case 'text': return { text: '', visible: true, tts: false, ttsVolume: 100, layout: centeredLayout(width, height, 240, 52) };
  case 'html': return {
    html: i18n.t('overlay.sample.html'),
    css: '.overlay-card {\n  padding: 24px 32px;\n  border-radius: 16px;\n  background: rgba(20, 20, 30, 0.9);\n  color: white;\n  font: 700 28px system-ui, sans-serif;\n  text-align: center;\n}\n.overlay-title { color: #c4b5fd; }\n.overlay-message { margin-top: 8px; }',
    js: i18n.t('overlay.sample.js'),
    layout: defaultLayout(width, height),
  };
  case 'iframe': return { url: '', layout: defaultLayout(width, height) };
  default: return {};
  }
};

const EVENT_DATA_VARIABLES: Record<string, string[]> = {
  onfollow: ['{DATA.user_name}', '{DATA.user_login}', '{DATA.followed_at}'],
  onsub: ['{DATA.user_name}', '{DATA.tier}', '{DATA.is_gift}'],
  ongift: ['{DATA.user_name}', '{DATA.total}', '{DATA.tier}', '{DATA.cumulative_total}'],
  onbits: ['{DATA.user_name}', '{DATA.bits}', '{DATA.message}', '{DATA.is_anonymous}'],
  onpowerup: ['{DATA.user_name}', '{DATA.user_input}', '{DATA.reward.title}', '{DATA.reward.cost}'],
  onpowerupclaim: ['{DATA.user_name}', '{DATA.user_input}', '{DATA.reward.title}', '{DATA.reward.cost}'],
  onraid: ['{DATA.from_broadcaster_user_name}', '{DATA.viewers}'],
  onchannelupdate: ['{DATA.title}', '{DATA.language}', '{DATA.category_name}'],
  onstreamonline: ['{DATA.type}', '{DATA.started_at}'],
};
const REWARD_VARIABLES = EVENT_DATA_VARIABLES.onpowerup!;

/** The variables an element of that trigger can use (the overlay fills them when it runs). */
export const variablesFor = (item: OverlayCatalogItem): string[] => {
  const common = ['{USER.username}', '{USER.displayName}', '{VALUE}', '{OVERLAY_HOST}'];
  const { trigger } = item;
  if (trigger.sourceType === 'command' || trigger.sourceType === 'builtin') {
    return [
      ...common, '{USER.id}', '{USER.isMod}', '{USER.isVip}', '{USER.isSub}', '{USER.isBroadcaster}',
      '{RESPONSE}', '{SILENT_RESPONSE}', '{ENDPOINT_RESPONSE.}', '{DATA.input}',
    ];
  }
  const data = trigger.sourceType === 'powerup' ? REWARD_VARIABLES : EVENT_DATA_VARIABLES[trigger.eventKey.toLowerCase()] ?? ['{DATA.}'];
  return [...common, '{MESSAGE}', '{EVENT_NAME}', '{EVENT_TYPE}', '{RESPONSE}', ...data];
};

/** The overlay token is the last segment of its URL (`/overlay/<token>`). */
export const overlayTokenOf = (url: string): string => decodeURIComponent(new URL(url, window.location.href).pathname.split('/').filter(Boolean).at(-1) ?? '');

/** The editor's test, as the overlay runtime reads it (apps/overlay/src/main.ts, `PreviewMessage`). */
export const buildPreviewMessage = (
  { overlayUrl, width, height, item, draft, assets }: {
    overlayUrl: string; width: number; height: number; item: OverlayCatalogItem; draft: TriggerDraft; assets: OverlayAsset[];
  },
) => {
  const elements = draft.elements.map((element, position) => {
    const asset = element.assetId === undefined ? undefined : assets.find((candidate) => candidate.id === element.assetId);
    return {
      id: position + 1,
      position,
      type: element.type,
      durationSeconds: element.durationSeconds,
      delaySeconds: element.delaySeconds,
      config: element.config,
      ...(asset ? { asset: { ...asset, url: new URL(asset.url, overlayUrl).toString() } } : {}),
    };
  });
  const sample = {
    username: 'test_user',
    displayName: i18n.t('overlay.sample.displayName'),
    message: i18n.t('overlay.sample.message'),
    response: i18n.t('overlay.sample.response'),
    value: i18n.t('overlay.sample.value'),
  };
  const { trigger } = item;
  const isCommand = trigger.sourceType === 'command' || trigger.sourceType === 'builtin';
  return {
    type: 'RUNGE_OVERLAY_PREVIEW' as const,
    token: overlayTokenOf(overlayUrl),
    config: { width, height, triggers: [{ key: item.key, trigger, enabled: true, elements }] },
    event: {
      type: 'COMMAND_EXECUTED',
      key: isCommand ? item.label : null,
      value: {
        source: isCommand ? 'command' : 'event',
        data: { username: sample.username, user_name: sample.displayName, message: sample.message, user_input: sample.message },
        response: sample.response,
        silentResponse: sample.response,
        commandValue: sample.value,
        user: { id: '123', username: sample.username, displayName: sample.displayName, isBroadcaster: false, isMod: false, isVip: false, isSubscriber: false },
        ...(isCommand ? {} : { event: { key: trigger.eventKey, sourceType: trigger.sourceType, action: 'preview', username: sample.username, message: sample.message } }),
        overlayTriggers: [item.key],
      },
    },
  };
};

/** The custom HTML element as the editor's canvas shows it (the overlay runtime builds the same). */
export const composeHtmlDocument = ({ html, css, js }: { html: string; css: string; js: string }) => [
  '<!doctype html>\n<html>\n<head>\n<meta charset="utf-8">',
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data: blob:; media-src data: blob:; font-src data:; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; connect-src \'none\'; object-src \'none\'; form-action \'none\';">',
  `<style>html,body{margin:0;background:transparent!important}\n${css.replace(/<\/style/gi, '<\\/style')}\n</style>\n</head>\n<body>\n${html}`,
  `<script>\n${js.replace(/<\/script/gi, '<\\/script')}\n</script>\n</body>\n</html>`,
].join('\n');
