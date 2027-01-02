import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { timerSchema, type Timer } from '@runge-bot/contracts/channels';
import { useCurrentChannel } from '../../channel/currentChannel';
import { SaveBar } from '../../ui/SaveBar';
import { Button } from '../../ui/Button';
import { allowNextUnsavedNavigation, UnsavedChangesGuard } from '../../ui/UnsavedChangesGuard';
import { Card } from '../../ui/Card';
import { Field, FormRow, Input } from '../../ui/form';
import { BackIcon, backLinkClass, PageHeader } from '../../ui/layout';
import { Alert, ErrorMessage, explainError } from '../../ui/messages';
import { FormSkeleton } from '../../ui/Skeleton';
import { useToast } from '../../ui/Toast';
import { EditorGuide } from '../../docs/EditorGuide';
import { GuideLink } from '../../docs/GuideLink';
import { TemplateHelp, useTemplateField } from '../../docs/TemplateHelp';
import { TemplateField } from '../template/TemplateField';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { timerListSchema } from './TimersPage';
import { useItemForm } from '../useItemForm';
import { FirstCreateCoach, firstCreateAction, GuideHelpButton, useFirstCreateGuide } from '../FirstCreateGuide';
import { currentLanguage } from '../../i18n';

const BackToTimers = ({ channelId }: { channelId: string }) => {
  const { t } = useTranslation();
  return (
    <Link className={backLinkClass} to="/channels/$channelId/timers" params={{ channelId: String(channelId) }}>
      <BackIcon aria-hidden />
      {t('timerEditor.back')}
    </Link>
  );
};

/** A timer; without `timer`, a new one (its name cannot change later). */
const TimerForm = ({ channelId, timer }: { channelId: string; timer?: Timer }) => {
  const { t } = useTranslation();
  const id = useId();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const save = useChannelWrite(channelId, 'timers', timerSchema);
  const isAdding = !timer;
  const firstCreate = useFirstCreateGuide(String(channelId), 'timers');
  const [variablesOpen, setVariablesOpen] = useState(false);
  // Closing the guide keeps the text it started with; opened later, only the fields nobody touched take it.
  const firstAction = firstCreate.opened ? firstCreateAction('timers', currentLanguage()) : '';
  const { form, dirty, set, markSaved } = useItemForm({
    name: timer?.name ?? '',
    minutes: String(timer?.intervalMinutes ?? 15),
    chatLines: String(timer?.minChatLines ?? 0),
    action: timer?.action ?? firstAction,
    description: timer?.description ?? '',
  });
  const { name, minutes, chatLines, action, description } = form;
  const { field: actionField, target: actionTarget } = useTemplateField();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(
      { path: channelPath(channelId, 'timers', name.trim()), method: 'PUT', body: { intervalMinutes: Number(minutes), minChatLines: Number(chatLines), action, description } },
      {
        onSuccess: (saved) => {
          markSaved(form);
          allowNextUnsavedNavigation();
          if (isAdding) firstCreate.complete();
          if (!isAdding) {
            showToast({ tone: 'success', title: t('toast.timerSaved.title', { name: saved.name }) });
            void navigate({ to: '/channels/$channelId/timers', params: { channelId: String(channelId) } });
            return;
          }
          showToast({
            tone: 'success',
            title: t('toast.timerAdded.title', { name: saved.name }),
            description: t('toast.timerAdded.description'),
            target: {
              to: '/channels/$channelId/timers/$name',
              params: { channelId: String(channelId), name: saved.name },
            },
          });
          void navigate({
            to: '/channels/$channelId/timers',
            params: { channelId: String(channelId) },
            search: { search: saved.name },
          });
        },
        onError: (error) => showToast({
          tone: 'error',
          title: t('toast.timerError.title', { reason: explainError(error) }),
        }),
      },
    );
  };

  const guide = <EditorGuide kind="timer" contexts={['timer']} target={actionTarget} compact={!isAdding} />;

  return (
    <div className="flex flex-col gap-5">
      <UnsavedChangesGuard dirty={dirty} />
      {isAdding && <FirstCreateCoach resource="timers" active={firstCreate.active} again={firstCreate.again} onClose={firstCreate.dismiss} showVariablesPanel={variablesOpen} />}
      {isAdding && guide}
      <form className="flex min-w-0 flex-col gap-5" onSubmit={submit} aria-label={t('timerEditor.formLabel')}>
        {!isAdding && guide}
        <Card>
          <FormRow className={timer ? undefined : 'lg:grid-cols-3'}>
            {!timer && (
              <Field label={t('common.name')} htmlFor={`${id}-name`} hint={t('timerEditor.nameHint')}>
                <Input id={`${id}-name`} data-first-create={firstCreate.active ? 'timers-name' : undefined} value={name} onChange={(event) => set('name', event.target.value)} required />
              </Field>
            )}
            <Field label={t('timerEditor.minutes')} htmlFor={`${id}-minutes`}>
              <Input
                id={`${id}-minutes`}
                type="number"
                min={1}
                step={1}
                value={minutes}
                onChange={(event) => set('minutes', event.target.value)}
                required
              />
            </Field>
            <Field label={t('timerEditor.chatLines')} htmlFor={`${id}-chat-lines`} hint={t('timerEditor.chatLinesHint')}>
              <Input
                id={`${id}-chat-lines`}
                type="number"
                min={0}
                max={1000}
                step={1}
                value={chatLines}
                onChange={(event) => set('chatLines', event.target.value)}
                required
              />
            </Field>
          </FormRow>
          <Field label={t('common.action')} labelAction={<span data-first-create={firstCreate.active ? 'timers-variables' : undefined}><TemplateHelp contexts={['timer']} target={actionTarget} firstCreatePanelTarget={firstCreate.active ? 'timers-variablesPanel' : undefined} onOpenChange={setVariablesOpen} /></span>} htmlFor={`${id}-action`} hint={t('timerEditor.actionHint')}>
            <TemplateField ref={actionField} id={`${id}-action`} label={t('common.action')} contexts={['timer']} data-first-create={firstCreate.active ? 'timers-reply' : undefined} className="min-h-36" value={action} onChange={(value) => set('action', value)} required />
          </Field>
          <Field label={t('common.description')} htmlFor={`${id}-description`}>
            <Input id={`${id}-description`} value={description} onChange={(event) => set('description', event.target.value)} />
          </Field>
        </Card>
        <SaveBar dirty={dirty}>
          <Button type="submit" variant="primary" disabled={save.isPending} data-first-create={firstCreate.active ? 'timers-save' : undefined}>{timer ? t('common.save') : t('timerEditor.create')}</Button>
        </SaveBar>
      </form>
    </div>
  );
};

export const NewTimerPage = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  return (
    <>
      <PageHeader back={<BackToTimers channelId={channel.id} />} title={t('timerEditor.newTitle')} description={t('timerEditor.newDescription')} actions={<><GuideLink page="timers" /><GuideHelpButton channelId={channel.id} resource="timers" /></>} />
      <TimerForm channelId={channel.id} />
    </>
  );
};

export const EditTimerPage = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const { name } = useParams({ from: '/channels/$channelId/timers/$name' });
  const timers = useChannelQuery(channel.id, 'timers', channelPath(channel.id, 'timers'), timerListSchema);
  const timer = timers.data?.find((each) => each.name === name);
  return (
    <>
      <PageHeader back={<BackToTimers channelId={channel.id} />} title={name} actions={<GuideLink page="timers" />} />
      {timers.isPending && <FormSkeleton />}
      <ErrorMessage error={timers.error} />
      {timers.data && !timer && <Alert>{t('timerEditor.notFound', { name })}</Alert>}
      {timer && <TimerForm key={`${channel.id}/${timer.name}`} channelId={channel.id} timer={timer} />}
    </>
  );
};
