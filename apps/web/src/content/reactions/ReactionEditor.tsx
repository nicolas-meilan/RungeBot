import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { Check, TriangleAlert, X } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { reactionSchema, type Reaction } from '@runge-bot/contracts/channels';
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
import { GuideLink } from '../../docs/GuideLink';
import { TemplateHelp, useTemplateField } from '../../docs/TemplateHelp';
import { currentLanguage } from '../../i18n';
import { FirstCreateCoach, firstCreateAction, firstReactionPhrases, GuideHelpButton, useFirstCreateGuide } from '../FirstCreateGuide';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { TemplateAssist } from '../template/TemplateAssist';
import { TemplateField } from '../template/TemplateField';
import { useItemForm } from '../useItemForm';
import { PhraseBubble, ReactionOrCommand } from './PhraseBubble';
import { isCommandLike, isVeryShort, joinPhrases, messageExamples, parsePhrases } from './phrases';
import { reactionListSchema } from './ReactionsPage';

const DEFAULT_WAIT_SECONDS = 30;
const MIN_WAIT_SECONDS = 5;
const MAX_WAIT_SECONDS = 86400;

const BackToReactions = ({ channelId }: { channelId: string }) => {
  const { t } = useTranslation();
  return (
    <Link className={backLinkClass} to="/channels/$channelId/reactions" params={{ channelId }}>
      <BackIcon aria-hidden />
      {t('reactionEditor.back')}
    </Link>
  );
};

/** What the phrases mean while they are typed: each one as a bubble, what is wrong with them, and messages that do and do not fire them. */
const PhrasesPreview = ({ channelId, phrases }: { channelId: string; phrases: string[] }) => {
  const { t } = useTranslation();
  const [first] = phrases;
  if (!first) return null;
  const command = phrases.find(isCommandLike);
  if (command) {
    return (
      <p role="alert" className="m-0 flex items-start gap-2 rounded-lg bg-warn-soft px-3 py-2 text-[13px] leading-relaxed text-warn">
        <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          {t('reactionEditor.looksLikeCommand', { phrase: command })}{' '}
          <Link className="font-semibold text-warn underline" to="/channels/$channelId/commands/new" params={{ channelId }}>{t('reactions.compare.createCommand')}</Link>
        </span>
      </p>
    );
  }
  const short = phrases.find(isVeryShort);
  const examples = messageExamples(first, { after: t('reactionEditor.preview.after'), before: t('reactionEditor.preview.before') });
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-1.5">{phrases.map((phrase, index) => <PhraseBubble key={`${index}-${phrase}`}>{phrase}</PhraseBubble>)}</div>
      {short && (
        <p className="m-0 flex items-start gap-2 text-[13px] leading-relaxed text-warn">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t('reactionEditor.veryShort', { phrase: short })}
        </p>
      )}
      <dl className="m-0 grid gap-x-6 gap-y-3 rounded-lg border border-line bg-bg/50 p-3 text-[13px] sm:grid-cols-2">
        <div className="min-w-0">
          <dt className="mb-1 font-medium text-fg-soft">{t('reactionEditor.preview.fires')}</dt>
          {examples.fires.map((message) => (
            <dd key={message} className="m-0 flex items-start gap-1.5 leading-6 text-fg-muted"><Check className="mt-1 size-4 shrink-0 text-ok" aria-hidden /><span className="min-w-0 [overflow-wrap:anywhere]">{message}</span></dd>
          ))}
        </div>
        <div className="min-w-0">
          <dt className="mb-1 font-medium text-fg-soft">{t('reactionEditor.preview.ignored')}</dt>
          {examples.ignored.map((message) => (
            <dd key={message} className="m-0 flex items-start gap-1.5 leading-6 text-fg-muted"><X className="mt-1 size-4 shrink-0 text-error" aria-hidden /><span className="min-w-0 [overflow-wrap:anywhere]">{message}</span></dd>
          ))}
        </div>
      </dl>
    </div>
  );
};

/** A reaction; without `reaction`, a new one. */
const ReactionForm = ({ channelId, reaction }: { channelId: string; reaction?: Reaction }) => {
  const { t } = useTranslation();
  const id = useId();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const save = useChannelWrite(channelId, 'reactions', reactionSchema);
  const isAdding = !reaction;
  const firstCreate = useFirstCreateGuide(channelId, 'reactions');
  const [variablesOpen, setVariablesOpen] = useState(false);
  // Closing the guide keeps the greeting it started with; opened later, only the fields nobody touched take it.
  const starter = firstCreate.opened
    ? { phrases: firstReactionPhrases(currentLanguage()), action: firstCreateAction('reactions', currentLanguage()) }
    : { phrases: '', action: '' };
  const { form, dirty, set, markSaved } = useItemForm({
    phrases: reaction ? joinPhrases(reaction.phrases) : starter.phrases,
    action: reaction?.action ?? starter.action,
    cooldown: String(reaction?.cooldownSeconds ?? DEFAULT_WAIT_SECONDS),
    description: reaction?.description ?? '',
  });
  const phrases = parsePhrases(form.phrases);
  const { field: actionField, target: actionTarget } = useTemplateField();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(
      {
        path: reaction ? channelPath(channelId, 'reactions', String(reaction.id)) : channelPath(channelId, 'reactions'),
        method: reaction ? 'PUT' : 'POST',
        body: { phrases, action: form.action, description: form.description, cooldownSeconds: Number(form.cooldown || DEFAULT_WAIT_SECONDS) },
      },
      {
        onSuccess: (saved) => {
          const name = saved.phrases[0]!;
          markSaved(form);
          allowNextUnsavedNavigation();
          if (isAdding) firstCreate.complete();
          showToast(isAdding ? {
            tone: 'success',
            title: t('toast.reactionAdded.title', { name }),
            description: t('toast.reactionAdded.description'),
            target: { to: '/channels/$channelId/reactions/$reactionId', params: { channelId, reactionId: String(saved.id) } },
          } : { tone: 'success', title: t('toast.reactionSaved.title', { name }) });
          void navigate({ to: '/channels/$channelId/reactions', params: { channelId } });
        },
        onError: (error) => showToast({ tone: 'error', title: t('toast.reactionError.title', { reason: explainError(error) }) }),
      },
    );
  };

  return (
    <div className="flex flex-col gap-5">
      <UnsavedChangesGuard dirty={dirty} />
      {isAdding && <FirstCreateCoach resource="reactions" active={firstCreate.active} again={firstCreate.again} onClose={firstCreate.dismiss} showVariablesPanel={variablesOpen} />}
      {isAdding && <ReactionOrCommand channelId={channelId} />}
      <form className="flex min-w-0 flex-col gap-5" onSubmit={submit} aria-label={t('reactionEditor.formLabel')}>
        <Card>
          <Field label={t('reactionEditor.phrases')} htmlFor={`${id}-phrases`} hint={t('reactionEditor.phrasesHint')}>
            <Input
              id={`${id}-phrases`}
              data-first-create={firstCreate.active ? 'reactions-phrases' : undefined}
              value={form.phrases}
              placeholder={t('reactionEditor.phrasesPlaceholder')}
              onChange={(event) => set('phrases', event.target.value)}
              required
            />
          </Field>
          <PhrasesPreview channelId={channelId} phrases={phrases} />
          <Field label={t('reactionEditor.action')} labelAction={<span data-first-create={firstCreate.active ? 'reactions-variables' : undefined}><TemplateHelp contexts={['reaction']} target={actionTarget} firstCreatePanelTarget={firstCreate.active ? 'reactions-variablesPanel' : undefined} onOpenChange={setVariablesOpen} /></span>} htmlFor={`${id}-action`}>
            <TemplateField ref={actionField} id={`${id}-action`} label={t('reactionEditor.action')} contexts={['reaction']} data-first-create={firstCreate.active ? 'reactions-reply' : undefined} className="min-h-36" value={form.action} onChange={(value) => set('action', value)} required />
          </Field>
          <TemplateAssist
            channelId={channelId}
            input={{ kind: 'reaction', text: form.action }}
            target={actionTarget}
            onFix={(text) => set('action', text)}
          />
          <FormRow>
            <Field label={t('reactionEditor.wait')} htmlFor={`${id}-cooldown`} hint={t('reactionEditor.waitHint')}>
              <Input id={`${id}-cooldown`} type="number" min={MIN_WAIT_SECONDS} max={MAX_WAIT_SECONDS} step={1} value={form.cooldown} placeholder={String(DEFAULT_WAIT_SECONDS)} onChange={(event) => set('cooldown', event.target.value)} />
            </Field>
            <Field label={t('common.description')} htmlFor={`${id}-description`} hint={t('reactionEditor.descriptionHint')}>
              <Input id={`${id}-description`} value={form.description} onChange={(event) => set('description', event.target.value)} />
            </Field>
          </FormRow>
        </Card>
        <SaveBar dirty={dirty}>
          <Button type="submit" variant="primary" disabled={save.isPending || phrases.some(isCommandLike)} data-first-create={firstCreate.active ? 'reactions-save' : undefined}>{reaction ? t('common.save') : t('reactionEditor.create')}</Button>
        </SaveBar>
      </form>
    </div>
  );
};

export const NewReactionPage = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  return (
    <>
      <PageHeader back={<BackToReactions channelId={channel.id} />} title={t('reactionEditor.newTitle')} description={t('reactionEditor.newDescription')} actions={<><GuideLink page="reactions" /><GuideHelpButton channelId={channel.id} resource="reactions" /></>} />
      <ReactionForm channelId={channel.id} />
    </>
  );
};

export const EditReactionPage = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const { reactionId } = useParams({ from: '/channels/$channelId/reactions/$reactionId' });
  const reactions = useChannelQuery(channel.id, 'reactions', channelPath(channel.id, 'reactions'), reactionListSchema);
  const reaction = reactions.data?.find((each) => String(each.id) === reactionId);
  return (
    <>
      <PageHeader back={<BackToReactions channelId={channel.id} />} title={reaction ? `“${reaction.phrases[0]!}”` : t('reactionEditor.formLabel')} actions={<GuideLink page="reactions" />} />
      {reactions.isPending && <FormSkeleton />}
      <ErrorMessage error={reactions.error} />
      {reactions.data && !reaction && <Alert>{t('reactionEditor.notFound')}</Alert>}
      {reaction && <ReactionForm key={`${channel.id}/${reaction.id}`} channelId={channel.id} reaction={reaction} />}
    </>
  );
};
