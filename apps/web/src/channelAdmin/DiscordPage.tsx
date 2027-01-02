import { useQueryClient } from '@tanstack/react-query';
import { discordSchema, MAX_DISCORD_MESSAGE_LENGTH, type Discord, type SaveDiscord } from '@runge-bot/contracts/discord';
import { commandSchema } from '@runge-bot/contracts/channels';
import { Link } from '@tanstack/react-router';
import { Hash, Send, SquareTerminal, TriangleAlert, Zap } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { currentLanguage } from '../i18n';
import { LanguageSelect } from '../i18n/LanguageSelect';
import { z } from 'zod';
import { apiRequest } from '../api/apiClient';
import { useCurrentChannel } from '../channel/currentChannel';
import { AddDiscordChannel, ConnectDiscordForm } from '../content/discord/AddDiscordChannel';
import { DiscordWarning } from '../content/discord/DiscordWarning';
import { findDiscordChannel, useDeletedDiscord, useDiscord } from '../content/discord/useDiscord';
import { eventLabel, eventListSchema, isEventSource } from '../content/events/events';
import { channelPath, useChannelQuery, useChannelWrite } from '../content/resources';
import { Button } from '../ui/Button';
import { cn } from '../ui/cn';
import { ConfirmButton } from '../ui/ConfirmButton';
import { PageHeader } from '../ui/layout';
import { ErrorMessage, explainError } from '../ui/messages';
import { FormSkeleton, TableSkeleton } from '../ui/Skeleton';
import { Toggle } from '../ui/Switch';
import { Checkbox, Field, Input } from '../ui/form';
import { Select } from '../ui/Select';
import { GuideLink } from '../docs/GuideLink';
import { useResultToast } from '../content/resultToast';
import { useToast } from '../ui/Toast';
import { changedQueriesKey } from '../api/keys';
import { SettingsTabs } from './SettingsTabs';

const commandListSchema = z.array(commandSchema);

const TONES = {
  command: { card: 'border-accent/30 bg-accent-soft/40 hover:border-accent/60', text: 'text-accent' },
  event: { card: 'border-sky-400/30 bg-sky-400/5 hover:border-sky-400/60', text: 'text-sky-400' },
};

/** Two short lines, so that many of them still fit: the kind is its color and its icon. */
const UseBody = ({ kind, name, message, channelName, warning }: { kind: keyof typeof TONES; name: string; message: string; channelName?: string; warning?: ReactNode }) => {
  const { t } = useTranslation();
  const Icon = kind === 'command' ? SquareTerminal : Zap;
  return (
    <>
      <span className="flex items-center gap-2">
        <Icon className={cn('size-4 shrink-0', TONES[kind].text)} aria-hidden />
        <span className="sr-only">{t(`discord.kinds.${kind}`)}</span>
        <strong className={cn('min-w-0 flex-1 truncate text-sm text-fg', kind === 'command' && 'font-mono')}>{name}</strong>
        {channelName && <span className="flex max-w-1/2 items-center gap-0.5 text-xs font-semibold text-fg-soft"><Hash className="size-3 shrink-0" aria-hidden /><span className="truncate">{channelName}</span></span>}
        {warning}
      </span>
      <span className="truncate text-xs text-fg-muted">{message}</span>
    </>
  );
};

const cardClass = (kind: keyof typeof TONES) => cn('flex min-w-0 flex-col gap-1 rounded-lg border px-3 py-2 no-underline transition-colors', TONES[kind].card);

/** The commands and events that post in Discord, only to see them and go to edit one. */
const Uses = ({ channelId, channels }: { channelId: string; channels: { id: number; name: string }[] }) => {
  const { t } = useTranslation();
  const commands = useChannelQuery(channelId, 'commands', channelPath(channelId, 'commands'), commandListSchema);
  const events = useChannelQuery(channelId, 'events', channelPath(channelId, 'events'), eventListSchema);
  const nameOf = (config: { channelId?: number; channelName?: string } = {}) => {
    const found = findDiscordChannel(channels, config);
    if (!found) return config.channelName;
    return channels.length > 1 ? found.name : undefined;
  };
  const usedCommands = (commands.data ?? []).filter(({ definition }) => definition.discord);
  const usedEvents = (events.data ?? []).filter(({ discord }) => discord);
  if (commands.isPending || events.isPending) return <TableSkeleton rows={2} />;
  const failure = commands.error ?? events.error;
  if (failure) return <ErrorMessage error={failure} />;
  if (!usedCommands.length && !usedEvents.length) return <p className="m-0 text-sm text-fg-muted">{t('discord.noUses')}</p>;
  return (
    <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2 lg:grid-cols-3" aria-label={t('discord.uses')}>
      {usedCommands.map(({ id, aliases, definition }) => (
        <li key={id} className="contents">
          <Link className={cardClass('command')} to="/channels/$channelId/commands/$alias" params={{ channelId, alias: aliases[0]! }}>
            <UseBody kind="command" name={`!${aliases[0]}`} message={definition.discord?.message || definition.response} channelName={nameOf(definition.discord)} warning={<DiscordWarning config={definition.discord} />} />
          </Link>
        </li>
      ))}
      {usedEvents.map(({ sourceType, eventKey, action, discord }) => isEventSource(sourceType) && (
        <li key={`${sourceType}:${eventKey}`} className="contents">
          <Link className={cardClass('event')} to="/channels/$channelId/events/$sourceType/$eventKey" params={{ channelId, sourceType, eventKey }}>
            <UseBody kind="event" name={eventLabel(sourceType, eventKey)} message={discord?.message || action} channelName={nameOf(discord)} warning={<DiscordWarning config={discord} />} />
          </Link>
        </li>
      ))}
    </ul>
  );
};

const ChannelChoice = ({ channels, value, label, onChange }: {
  channels: Discord['channels']; value?: number; label: string; onChange: (id: number) => void;
}) => {
  const chosen = channels.find(({ id }) => id === value) ?? channels[0];
  if (channels.length < 2 || !chosen) return null;
  return (
    <div className="flex items-center gap-2">
      <Hash className="size-4 text-fg-muted" aria-hidden />
      <Select aria-label={label} value={String(chosen.id)} onValueChange={(id) => onChange(Number(id))} options={channels.map(({ id, name }) => ({ value: String(id), label: name }))} />
    </div>
  );
};

/** One thing that is posted on its own: what it is, then where, and its switch at the end, all in line. */
const Row = ({ id, label, hint, checked, disabled, onChange, children }: {
  id: string; label: string; hint: string; checked: boolean; disabled: boolean; onChange: (checked: boolean) => void; children?: ReactNode;
}) => (
  <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
    <div className="flex min-w-60 flex-1 flex-col gap-1">
      <label htmlFor={id} className="cursor-pointer text-sm font-medium text-fg">{label}</label>
      <span id={`${id}-hint`} className="text-xs leading-relaxed text-fg-muted">{hint}</span>
    </div>
    <div className="ml-auto flex items-center gap-4">
      {children}
      <Toggle id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} aria-describedby={`${id}-hint`} />
    </div>
  </div>
);

/** A message of the streamer's, saved with its button. Until they write one, the field follows `stored`. */
const Message = ({ id, label, hint, placeholder, stored, saving, onSave }: {
  id: string; label: string; hint: string; placeholder?: string; stored: string; saving: boolean; onSave: (message: string) => void;
}) => {
  const { t } = useTranslation();
  const [written, setWritten] = useState<string | null>(null);
  const message = written ?? stored;
  const changed = message.trim() !== stored;
  return (
    <form
      className="flex flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        if (changed && !saving) onSave(message.trim());
      }}
    >
      <Field label={label} htmlFor={id} hint={hint}>
        <div className="flex gap-2">
          <Input
            id={id}
            className="min-w-0 flex-1"
            value={message}
            maxLength={MAX_DISCORD_MESSAGE_LENGTH}
            placeholder={placeholder}
            onChange={(event) => setWritten(event.target.value === stored ? null : event.target.value)}
          />
          <Button type="submit" variant="primary" disabled={!changed || saving}>{t('common.save')}</Button>
        </div>
      </Field>
    </form>
  );
};

/** What is posted on its own: the summary of each stream and the winner of each giveaway, each in its channel. */
const Announcements = ({ discord, saving, onSave }: { discord: Discord; saving: boolean; onSave: (body: SaveDiscord, done?: string) => void }) => {
  const { t } = useTranslation();
  const { channels, shareSummary, shareQuiet, summaryChannelId, summaryMessage, shareWinners, winnerMessage, winnerChannelId } = discord;
  const language = discord.language ?? currentLanguage();
  const nameOf = (id?: number) => (channels.find((each) => each.id === id) ?? channels[0])?.name ?? '';
  return (
    <div className="flex flex-col divide-y divide-line rounded-xl border border-line">
      <div className="flex flex-col gap-4 p-4">
        <Row id="discord-summary" label={t('discord.shareSummary')} hint={t('discord.shareSummaryHint', { name: nameOf(summaryChannelId) })} checked={shareSummary} disabled={saving} onChange={(checked) => onSave({ shareSummary: checked })}>
          <ChannelChoice channels={channels} value={summaryChannelId} label={t('discord.summaryChannel')} onChange={(id) => onSave({ summaryChannelId: id })} />
        </Row>
        {shareSummary && (
          <div className="flex flex-col">
            <Checkbox checked={shareQuiet} disabled={saving} aria-describedby="discord-quiet-hint" onChange={(event) => onSave({ shareQuiet: event.target.checked })}>
              {t('discord.shareQuiet')}
            </Checkbox>
            <span id="discord-quiet-hint" className="pl-[30px] text-xs leading-relaxed text-fg-muted">{t('discord.shareQuietHint')}</span>
          </div>
        )}
        <Message
          id="discord-summary-message"
          label={t('discord.summaryMessage')}
          hint={t('discord.summaryMessageHint')}
          placeholder={t('discord.summaryPlaceholder', { lng: language })}
          stored={summaryMessage ?? ''}
          saving={saving}
          onSave={(message) => onSave({ summaryMessage: message }, t('discord.messageSaved'))}
        />
      </div>
      <div className="flex flex-col gap-3 p-4">
        <Row id="discord-winners" label={t('discord.shareWinners')} hint={t('discord.shareWinnersHint', { name: nameOf(winnerChannelId) })} checked={shareWinners} disabled={saving} onChange={(checked) => onSave({ shareWinners: checked })}>
          <ChannelChoice channels={channels} value={winnerChannelId} label={t('discord.winnerChannel')} onChange={(id) => onSave({ winnerChannelId: id })} />
        </Row>
        {shareWinners && (
          <Message
            id="discord-winner-message"
            label={t('discord.winnerMessage')}
            hint={t('discord.winnerMessageHint')}
            stored={winnerMessage ?? t('discord.winnerDefault', { lng: language })}
            saving={saving}
            onSave={(message) => onSave({ winnerMessage: message }, t('discord.messageSaved'))}
          />
        )}
      </div>
    </div>
  );
};

const Banner = ({ title, text, action }: { title: string; text: string; action?: ReactNode }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-linear-to-r from-accent/25 to-sky-400/10 px-5 py-5 sm:px-6">
    <div>
      <h2 className="m-0 text-lg font-semibold text-fg">{title}</h2>
      <p className="mt-1 mb-0 text-sm text-fg-soft">{text}</p>
    </div>
    {action}
  </div>
);

export const DiscordPage = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const { showToast } = useToast();
  const discord = useDiscord(channel.id);
  const deleted = useDeletedDiscord(channel.id, !!discord.data?.channels.length);
  const queryClient = useQueryClient();
  const write = useChannelWrite(channel.id, 'discord', discordSchema);
  const channels = discord.data?.channels ?? [];

  const failed = (error: unknown) => showToast({ tone: 'error', title: explainError(error) });
  const { report } = useResultToast();
  // Only a message says that it was saved: a switch or a selector already shows it.
  const save = (body: SaveDiscord, done?: string) => { void report(write.mutateAsync({ path: channelPath(channel.id, 'discord'), method: 'PUT', body }), done); };
  const test = async () => {
    try {
      for (const { id } of channels) {
        await apiRequest(channelPath(channel.id, 'discord', 'test'), undefined, { method: 'POST', body: { channelId: id, message: t('discord.testMessage', { lng: discord.data?.language ?? currentLanguage() }) } });
      }
      showToast({ tone: 'success', title: t('discord.testSent') });
    } catch (error) {
      failed(error);
      // Its webhook may be gone: ask again.
      void queryClient.invalidateQueries({ queryKey: changedQueriesKey(channel.id, 'discord') });
    }
  };

  return (
    <>
      <PageHeader title={t('settings.title')} actions={<GuideLink page="discord" />} />
      <SettingsTabs />
      {discord.isPending && <FormSkeleton />}
      <ErrorMessage error={discord.error} />
      {discord.data && (
        <section className="overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
          {channels.length === 0 ? (
            <>
              <Banner title={t('discord.title')} text={t('discord.intro')} />
              <div className="flex flex-col gap-4 p-5 sm:px-6">
                <ol className="m-0 grid list-none gap-3 p-0 lg:grid-cols-3">
                  {(['open', 'copy', 'paste'] as const).map((step, index) => (
                    <li key={step} className="flex items-start gap-2.5 text-sm text-fg-soft">
                      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-bold text-accent">{index + 1}</span>
                      <span className="pt-0.5">{t(`discord.steps.${step}`)}</span>
                    </li>
                  ))}
                </ol>
                <ConnectDiscordForm channelId={channel.id} inline />
              </div>
            </>
          ) : (
            <>
              <Banner
                title={t('discord.connected')}
                text={t('discord.connectedText')}
                action={<Button variant="primary" onClick={() => void test()}><Send aria-hidden />{t('discord.test')}</Button>}
              />
              <div className="flex flex-col gap-5 p-5 sm:p-6">
                <div className="flex flex-col items-start gap-3">
                  <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                    {channels.map(({ id, name }) => (
                      <li key={id} className="flex max-w-full min-w-0 items-center gap-2 rounded-lg border border-line-strong bg-raised py-0.5 pr-0.5 pl-3 text-sm font-semibold text-fg">
                        {deleted.data?.deleted.includes(id) ? (
                          <span role="img" aria-label={t('discord.deleted', { name })} title={t('discord.deleted', { name })} className="inline-flex shrink-0 text-warn">
                            <TriangleAlert className="size-4" aria-hidden />
                          </span>
                        ) : <span className="size-2 shrink-0 rounded-full bg-ok-dot" aria-hidden />}
                        <Hash className="size-3.5 shrink-0 text-fg-muted" aria-hidden />
                        <span className="min-w-0 truncate" title={name}>{name}</span>
                        <ConfirmButton
                          iconOnly
                          label={t('discord.removeLabel', { name })}
                          question={t('discord.removeQuestion', { name })}
                          pending={write.isPending}
                          onConfirm={() => write.mutate({ path: channelPath(channel.id, 'discord', 'channels', String(id)), method: 'DELETE' }, { onError: failed })}
                        />
                      </li>
                    ))}
                  </ul>
                  <AddDiscordChannel channelId={channel.id} label={t('discord.newChannel')} />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="m-0 text-sm font-semibold text-fg">{t('discord.language')}</p>
                    <p className="mt-0.5 mb-0 text-xs text-fg-muted">{t('discord.languageHint')}</p>
                  </div>
                  <LanguageSelect
                    className="w-40"
                    ariaLabel={t('discord.language')}
                    value={discord.data.language ?? currentLanguage()}
                    onValueChange={(language) => save({ language })}
                  />
                </div>
                <Announcements discord={discord.data} saving={write.isPending} onSave={save} />
                <Uses channelId={channel.id} channels={channels} />
              </div>
            </>
          )}
        </section>
      )}
    </>
  );
};
