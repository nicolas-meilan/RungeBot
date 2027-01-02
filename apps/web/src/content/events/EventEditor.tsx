import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { useId, useMemo, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { eventSchema, type Event } from '@runge-bot/contracts/channels';
import { useCurrentChannel } from '../../channel/currentChannel';
import { SaveBar } from '../../ui/SaveBar';
import { Button } from '../../ui/Button';
import { allowNextUnsavedNavigation, UnsavedChangesGuard } from '../../ui/UnsavedChangesGuard';
import { Card } from '../../ui/Card';
import { Field, Input } from '../../ui/form';
import { BackIcon, backLinkClass, PageHeader } from '../../ui/layout';
import { Alert, ErrorMessage, explainError } from '../../ui/messages';
import { FormSkeleton } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { DiscordFields } from '../discord/DiscordFields';
import { onlyDiscordAllowed, toDiscordConfig, toDiscordForm } from '../discord/useDiscord';
import { GuideLink } from '../../docs/GuideLink';
import { eventVariablesFor } from '../../docs/reference';
import { TemplateHelp, useTemplateField } from '../../docs/TemplateHelp';
import { TemplateAssist } from '../template/TemplateAssist';
import { TemplateField } from '../template/TemplateField';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { eventLabel, eventListSchema, eventSubWhen, isEventSource, type EventSource } from './events';
import { FirstCreateCoach, firstCreateAction, GuideHelpButton, useFirstCreateGuide } from '../FirstCreateGuide';
import { useItemForm } from '../useItemForm';
import { currentLanguage } from '../../i18n';

const BackToEvents = ({ channelId }: { channelId: string }) => {
  const { t } = useTranslation();
  return (
    <Link className={backLinkClass} to="/channels/$channelId/events" params={{ channelId: String(channelId) }}>
      <BackIcon aria-hidden />
      {t('eventEditor.back')}
    </Link>
  );
};

/** The action of one event; without `eventKey`, a new channel point reward (its title is the key). */
const EventForm = ({ channelId, sourceType, eventKey, event }: {
  channelId: string; sourceType: EventSource; eventKey?: string; event?: Event;
}) => {
  const { t } = useTranslation();
  const id = useId();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const save = useChannelWrite(channelId, 'events', eventSchema);
  const firstCreate = useFirstCreateGuide(String(channelId), 'events');
  const [variablesOpen, setVariablesOpen] = useState(false);
  const isAdding = !event;
  // Closing the guide keeps the text it started with; opened later, only the fields nobody touched take it.
  const firstAction = firstCreate.opened ? firstCreateAction('events', currentLanguage()) : '';
  const { form, dirty, set, markSaved } = useItemForm({ reward: '', action: event?.action ?? firstAction, description: event?.description ?? '', cooldownSeconds: event?.cooldownSeconds ? String(event.cooldownSeconds) : '', ...toDiscordForm(event?.discord) });
  const { reward, action, description, cooldownSeconds } = form;
  const { field: actionField, target: actionTarget } = useTemplateField();
  const eventVariables = useMemo(() => eventVariablesFor(sourceType, eventKey ?? ''), [sourceType, eventKey]);

  const submit = (formEvent: FormEvent) => {
    formEvent.preventDefault();
    save.mutate(
      { path: channelPath(channelId, 'events', sourceType, eventKey ?? reward.trim()), method: 'PUT', body: { action, description, discord: toDiscordConfig(form) ?? (event?.discord ? null : undefined), cooldownSeconds: Number(cooldownSeconds) || (event?.cooldownSeconds ? null : undefined) } },
      {
        onSuccess: (saved) => {
          markSaved(form);
          allowNextUnsavedNavigation();
          if (isAdding) firstCreate.complete();
          if (!isAdding) {
            showToast({ tone: 'success', title: t('toast.eventSaved.title', { name: eventLabel(saved.sourceType, saved.eventKey) }) });
            void navigate({ to: '/channels/$channelId/events', params: { channelId: String(channelId) } });
            return;
          }
          const displayName = eventLabel(saved.sourceType, saved.eventKey);
          showToast({
            tone: 'success',
            title: t('toast.eventAdded.title', { name: displayName }),
            description: t('toast.eventAdded.description'),
            target: {
              to: '/channels/$channelId/events/$sourceType/$eventKey',
              params: { channelId: String(channelId), sourceType: saved.sourceType, eventKey: saved.eventKey },
            },
          });
          void navigate({
            to: '/channels/$channelId/events',
            params: { channelId: String(channelId) },
            search: { search: displayName },
          });
        },
        onError: (error) => showToast({
          tone: 'error',
          title: t('toast.eventError.title', { reason: explainError(error) }),
        }),
      },
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <UnsavedChangesGuard dirty={dirty} />
      {isAdding && <FirstCreateCoach resource="events" active={firstCreate.active} again={firstCreate.again} onClose={firstCreate.dismiss} showVariablesPanel={variablesOpen} />}
      {isAdding && firstCreate.active && eventKey !== undefined && <p data-first-create="events-name" className="m-0 rounded-lg border border-accent/30 bg-accent-soft/10 px-3 py-2 text-sm text-fg-muted">{eventLabel(sourceType, eventKey)}</p>}
      <form className="flex min-w-0 flex-col gap-5" onSubmit={submit} aria-label={t('eventEditor.formLabel')}>
        <Card>
          {eventKey === undefined && (
            <Field label={t('eventEditor.reward')} htmlFor={`${id}-reward`} hint={t('eventEditor.rewardHint')}>
              <Input id={`${id}-reward`} data-first-create={firstCreate.active && eventKey === undefined ? 'events-name' : undefined} value={reward} onChange={(change) => set('reward', change.target.value)} required />
            </Field>
          )}
          <Field label={t('common.action')} labelAction={<span data-first-create={firstCreate.active ? 'events-variables' : undefined}><TemplateHelp contexts={['event']} eventVariables={eventVariables} target={actionTarget} firstCreatePanelTarget={firstCreate.active ? 'events-variablesPanel' : undefined} onOpenChange={setVariablesOpen} /></span>} htmlFor={`${id}-action`}>
            <TemplateField ref={actionField} id={`${id}-action`} label={t('common.action')} contexts={['event']} eventVariables={eventVariables} data-first-create={firstCreate.active ? 'events-reply' : undefined} className="min-h-36" value={action} onChange={(value) => set('action', value)} required={!onlyDiscordAllowed(form)} />
          </Field>
          <TemplateAssist
            channelId={channelId}
            input={{ kind: 'event', text: action, eventKey: (eventKey ?? reward.trim().toLowerCase()) || 'onpowerup' }}
            target={actionTarget}
            onFix={(text) => set('action', text)}
          />
          <DiscordFields form={form} onChange={(field, value) => set(field, value as never)} contexts={['event']} eventVariables={eventVariables} preview={{ kind: 'event', text: form.discordMessage, eventKey: (eventKey ?? reward.trim().toLowerCase()) || 'onpowerup' }} />
          <Field label={t('common.description')} htmlFor={`${id}-description`}>
            <Input id={`${id}-description`} value={description} onChange={(change) => set('description', change.target.value)} />
          </Field>
          <Field label={t('eventEditor.cooldown')} htmlFor={`${id}-cooldown`} hint={t(eventKey === 'onstreamonline' ? 'eventEditor.cooldownStartHint' : 'eventEditor.cooldownHint')}>
            <Input className="max-w-32" id={`${id}-cooldown`} type="number" min={0} max={86400} step={1} placeholder="0" value={cooldownSeconds} onChange={(change) => set('cooldownSeconds', change.target.value)} />
          </Field>
        </Card>
        <SaveBar dirty={dirty}>
          <Button type="submit" variant="primary" disabled={save.isPending} data-first-create={firstCreate.active ? 'events-save' : undefined}>{t('common.save')}</Button>
        </SaveBar>
      </form>
    </div>
  );
};

export const NewRewardEventPage = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  return (
    <>
      <PageHeader back={<BackToEvents channelId={channel.id} />} title={t('eventEditor.newTitle')} description={t('eventEditor.newDescription')} actions={<><GuideLink page="events" /><GuideHelpButton channelId={channel.id} resource="events" /></>} />
      <EventForm channelId={channel.id} sourceType="powerup" />
    </>
  );
};

export const EditEventPage = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const { sourceType, eventKey } = useParams({ from: '/channels/$channelId/events/$sourceType/$eventKey' });
  const events = useChannelQuery(channel.id, 'events', channelPath(channel.id, 'events'), eventListSchema);
  if (!isEventSource(sourceType)) {
    return (
      <>
        <PageHeader back={<BackToEvents channelId={channel.id} />} title={t('eventEditor.unknownTitle')} />
        <Alert>{t('eventEditor.unknownSource', { source: sourceType })}</Alert>
      </>
    );
  }
  const event = events.data?.find((each) => each.sourceType === sourceType && each.eventKey === eventKey.toLowerCase());
  const when = sourceType === 'eventsub' ? eventSubWhen(eventKey) : t('eventEditor.rewardWhen');
  return (
    <>
      <PageHeader back={<BackToEvents channelId={channel.id} />} title={eventLabel(sourceType, eventKey)} description={when} actions={<><GuideLink page="events" />{events.data && !event && <GuideHelpButton channelId={channel.id} resource="events" />}</>} />
      {events.isPending && <FormSkeleton />}
      <ErrorMessage error={events.error} />
      {events.data && <EventForm key={`${channel.id}/${sourceType}/${eventKey}`} channelId={channel.id} sourceType={sourceType} eventKey={eventKey} event={event} />}
    </>
  );
};
