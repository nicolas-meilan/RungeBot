import * as Dialog from '@radix-ui/react-dialog';
import { BellRing, X } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { OverlaySettings, OverlayTriggerInput } from '@runge-bot/contracts/overlay';
import { overlayVariablesFor } from '../../docs/reference';
import { currentLanguage, type Language } from '../../i18n';
import { LanguageSelect } from '../../i18n/LanguageSelect';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { Checkbox } from '../../ui/form';
import { LOGO_URL } from '../../ui/logo';
import { eventLabel } from '../events/events';
import { TemplateField } from '../template/TemplateField';
import { BASE_ALERT_EVENTS, baseAlertMessage, baseAlertTrigger, isBaseAlertReady, type BaseAlertEvent } from './baseAlerts';

const VARIABLES = Object.fromEntries(BASE_ALERT_EVENTS.map((event) => (
  [event, overlayVariablesFor({ sourceType: 'eventsub', eventKey: event })]
))) as Record<BaseAlertEvent, ReturnType<typeof overlayVariablesFor>>;

const forEachEvent = <T,>(valueOf: (event: BaseAlertEvent) => T): Record<BaseAlertEvent, T> => (
  Object.fromEntries(BASE_ALERT_EVENTS.map((event) => [event, valueOf(event)])) as Record<BaseAlertEvent, T>
);

/** What to add: the events, their messages (in the chosen language until edited), and whether a raid shows a clip. */
const BaseAlertsForm = ({ canvas, taken, pending, onSave }: {
  canvas: OverlaySettings;
  taken: ReadonlySet<string>;
  pending: boolean;
  onSave: (triggers: OverlayTriggerInput[]) => void;
}) => {
  const { t } = useTranslation();
  const id = useId();
  // The language of the messages only: the panel keeps its own.
  const [language, setLanguage] = useState<Language>(currentLanguage);
  const [chosen, setChosen] = useState(() => forEachEvent((event) => !taken.has(event)));
  const [edited, setEdited] = useState<Partial<Record<BaseAlertEvent, string>>>({});
  const [withClip, setWithClip] = useState(true);
  const messageOf = (event: BaseAlertEvent) => edited[event] ?? baseAlertMessage(language, event);
  const events = BASE_ALERT_EVENTS.filter((event) => chosen[event]);
  const replaced = events.filter((event) => taken.has(event)).length;
  const added = events.length - replaced;
  const ready = events.length > 0 && events.every((event) => isBaseAlertReady(event, messageOf(event), withClip));

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm font-medium text-fg-soft">{t('overlay.baseAlerts.language')}</span>
          <LanguageSelect value={language} onValueChange={setLanguage} ariaLabel={t('overlay.baseAlerts.language')} className="w-40" />
        </div>
        <ul className="m-0 flex list-none flex-col p-0">
          {BASE_ALERT_EVENTS.map((event) => {
            const label = eventLabel('eventsub', event);
            const messageLabel = t('overlay.baseAlerts.message', { event: label });
            return (
              <li key={event} className="flex min-w-0 flex-col gap-2 border-t border-line py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <div className="flex min-w-0 items-center gap-2">
                    <Checkbox checked={chosen[event]} onChange={(change) => setChosen({ ...chosen, [event]: change.target.checked })}>{label}</Checkbox>
                    {taken.has(event) && <Badge tone="warn">{t('overlay.baseAlerts.taken')}</Badge>}
                  </div>
                  {event === 'onraid' && <Checkbox checked={withClip} onChange={(change) => setWithClip(change.target.checked)}>{t('overlay.baseAlerts.withClip')}</Checkbox>}
                </div>
                <TemplateField
                  id={`${id}-${event}`} label={messageLabel} variables={VARIABLES[event]} singleLine
                  value={messageOf(event)} onChange={(message) => setEdited((current) => (message === messageOf(event) ? current : { ...current, [event]: message }))}
                />
                {taken.has(event) && chosen[event] && <p className="m-0 text-xs text-warn">{t('overlay.baseAlerts.replaceWarning')}</p>}
              </li>
            );
          })}
        </ul>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line p-5">
        <span className="text-xs text-fg-muted">{t('overlay.baseAlerts.canvas', { width: canvas.width, height: canvas.height })}</span>
        <div className="flex flex-wrap gap-2">
          <Dialog.Close asChild><Button>{t('common.cancel')}</Button></Dialog.Close>
          <Button
            variant="primary" disabled={!ready || pending}
            onClick={() => onSave(events.map((event) => baseAlertTrigger({ event, message: messageOf(event), withClip, ...canvas })))}
          >
            {added && replaced ? t('overlay.baseAlerts.addAndReplace', { added, replaced }) : replaced ? t('overlay.baseAlerts.replace', { count: replaced }) : t('overlay.baseAlerts.add', { count: added })}
          </Button>
        </div>
      </div>
    </>
  );
};

/** The ready-made alerts of the most common events, in a dialog opened from the page header or its notice. */
export const BaseAlertsDialog = ({ open, onOpenChange, ready, highlighted, ...form }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The canvas and the catalog are loaded: what is taken and the sizes are known. */
  ready: boolean;
  /** The channel has none of them yet: the button stands out. */
  highlighted: boolean;
  canvas: OverlaySettings;
  /** The events that already have an alert (or one being edited): replacing it takes a click. */
  taken: ReadonlySet<string>;
  pending: boolean;
  onSave: (triggers: OverlayTriggerInput[]) => void;
}) => {
  const { t } = useTranslation();
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Trigger asChild>
        <Button variant={highlighted ? 'primary' : 'secondary'} disabled={!ready} data-first-create="overlay-alerts"><BellRing aria-hidden />{t('overlay.baseAlerts.title')}</Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl border border-line bg-surface shadow-pop outline-none">
          <div className="flex items-start gap-3 border-b border-line p-5">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent"><BellRing aria-hidden className="size-[18px]" /></span>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="m-0 text-base font-semibold text-fg">{t('overlay.baseAlerts.title')}</Dialog.Title>
              <Dialog.Description className="mt-1 mb-0 text-sm text-fg-muted">{t('overlay.baseAlerts.description')}</Dialog.Description>
            </div>
            <Dialog.Close asChild><Button variant="ghost" size="iconSm" aria-label={t('common.close')}><X aria-hidden /></Button></Dialog.Close>
          </div>
          <BaseAlertsForm {...form} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};

const dismissedKey = (channelId: string) => `runge-base-alerts-dismissed:${channelId}`;

/** Offers the base alerts to a channel without any of them, until it adds one or closes the notice. */
export const BaseAlertsNotice = ({ channelId, onOpen }: { channelId: string; onOpen: () => void }) => {
  const { t } = useTranslation();
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(dismissedKey(channelId)) === '1'; } catch { return false; }
  });
  if (dismissed) return null;
  const dismiss = () => {
    setDismissed(true);
    try { localStorage.setItem(dismissedKey(channelId), '1'); } catch { /* It stays closed for this view. */ }
  };
  return (
    <section aria-label={t('overlay.baseAlerts.noticeTitle')} className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border border-accent/40 bg-accent-soft p-4">
      <img src={LOGO_URL} alt="" className="size-12 shrink-0" />
      <div className="min-w-0 flex-[1_1_12rem]">
        <h2 className="m-0 text-sm font-semibold text-fg">{t('overlay.baseAlerts.noticeTitle')}</h2>
        <p className="m-0 text-sm text-fg-soft">{t('overlay.baseAlerts.noticeText')}</p>
      </div>
      <div className="flex items-center gap-1">
        <Button variant="primary" onClick={onOpen}>{t('overlay.baseAlerts.choose')}</Button>
        <Button variant="ghost" size="iconSm" aria-label={t('overlay.baseAlerts.dismiss')} title={t('overlay.baseAlerts.dismiss')} onClick={dismiss}><X aria-hidden /></Button>
      </div>
    </section>
  );
};
