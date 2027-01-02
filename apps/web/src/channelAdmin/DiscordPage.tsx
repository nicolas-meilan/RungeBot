import { discordSchema, MAX_WINNER_MESSAGE_LENGTH, type Discord, type SaveDiscord } from '@runge-bot/contracts/discord';
import { commandSchema } from '@runge-bot/contracts/channels';
import { Link } from '@tanstack/react-router';
import { ChevronRight, Hash, MessageSquare, Send, SquareTerminal, Zap } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { currentLanguage } from '../i18n';
import { z } from 'zod';
import { apiRequest } from '../api/apiClient';
import { useCurrentChannel } from '../channel/currentChannel';
import { AddDiscordChannel, ConnectDiscordForm } from '../content/discord/AddDiscordChannel';
import { useDiscord } from '../content/discord/useDiscord';
import { eventLabel, eventListSchema, isEventSource } from '../content/events/events';
import { channelPath, useChannelQuery, useChannelWrite } from '../content/resources';
import { Button } from '../ui/Button';
import { cn } from '../ui/cn';
import { ConfirmButton } from '../ui/ConfirmButton';
import { PageHeader } from '../ui/layout';
import { ErrorMessage, explainError } from '../ui/messages';
import { FormSkeleton, TableSkeleton } from '../ui/Skeleton';
import { Switch } from '../ui/Switch';
import { Field, Input } from '../ui/form';
import { Select } from '../ui/Select';
import { GuideLink } from '../docs/GuideLink';
import { useToast } from '../ui/Toast';
import { SettingsTabs } from './SettingsTabs';

const commandListSchema = z.array(commandSchema);

const TONES = {
  command: { card: 'border-accent/30 bg-accent-soft/40 hover:border-accent/60', text: 'text-accent' },
  event: { card: 'border-sky-400/30 bg-sky-400/5 hover:border-sky-400/60', text: 'text-sky-400' },
};

const UseBody = ({ kind, name, message, channelName }: { kind: keyof typeof TONES; name: string; message: string; channelName?: string }) => {
  const { t } = useTranslation();
  const Icon = kind === 'command' ? SquareTerminal : Zap;
  return (
    <>
      <span className={cn('flex items-center justify-between text-xs font-bold', TONES[kind].text)}>
        <span className="flex items-center gap-1.5"><Icon className="size-4" aria-hidden />{t(`discord.kinds.${kind}`)}</span>
        <ChevronRight className="size-4 text-fg-muted" aria-hidden />
      </span>
      <strong className={cn('truncate text-[15px] text-fg', kind === 'command' && 'font-mono')}>{name}</strong>
      <span className="truncate text-xs text-fg-muted">{message}</span>
      {channelName && <span className="flex items-center gap-1 text-xs font-semibold text-fg-soft"><Hash className="size-3" aria-hidden />{channelName}</span>}
    </>
  );
};

const cardClass = (kind: keyof typeof TONES) => cn('flex min-w-0 flex-col gap-2 rounded-xl border p-4 no-underline transition-colors', TONES[kind].card);

/** The commands and events that post in Discord, only to see them and go to edit one. */
const Uses = ({ channelId, channels }: { channelId: string; channels: { id: number; name: string }[] }) => {
  const { t } = useTranslation();
  const commands = useChannelQuery(channelId, 'commands', channelPath(channelId, 'commands'), commandListSchema);
  const events = useChannelQuery(channelId, 'events', channelPath(channelId, 'events'), eventListSchema);
  const nameOf = (id?: number) => (channels.length > 1 ? (channels.find((each) => each.id === id) ?? channels[0])?.name : undefined);
  const usedCommands = (commands.data ?? []).filter(({ definition }) => definition.discord);
  const usedEvents = (events.data ?? []).filter(({ discord }) => discord);
  if (commands.isPending || events.isPending) return <TableSkeleton rows={2} />;
  const failure = commands.error ?? events.error;
  if (failure) return <ErrorMessage error={failure} />;
  if (!usedCommands.length && !usedEvents.length) return <p className="m-0 text-sm text-fg-muted">{t('discord.noUses')}</p>;
  return (
    <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3" aria-label={t('discord.uses')}>
      {usedCommands.map(({ id, aliases, definition }) => (
        <li key={id} className="contents">
          <Link className={cardClass('command')} to="/channels/$channelId/commands/$alias" params={{ channelId, alias: aliases[0]! }}>
            <UseBody kind="command" name={`!${aliases[0]}`} message={definition.discord?.message || definition.response} channelName={nameOf(definition.discord?.channelId)} />
          </Link>
        </li>
      ))}
      {usedEvents.map(({ sourceType, eventKey, action, discord }) => isEventSource(sourceType) && (
        <li key={`${sourceType}:${eventKey}`} className="contents">
          <Link className={cardClass('event')} to="/channels/$channelId/events/$sourceType/$eventKey" params={{ channelId, sourceType, eventKey }}>
            <UseBody kind="event" name={eventLabel(sourceType, eventKey)} message={discord?.message || action} channelName={nameOf(discord?.channelId)} />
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

/** What is posted on its own: the summary of each stream and the winner of each giveaway, each in its channel. */
const Announcements = ({ discord, saving, onSave }: { discord: Discord; saving: boolean; onSave: (body: SaveDiscord) => void }) => {
  const { t } = useTranslation();
  const { channels, shareSummary, summaryChannelId, shareWinners, winnerMessage, winnerChannelId } = discord;
  const [message, setMessage] = useState(winnerMessage ?? '');
  const nameOf = (id?: number) => (channels.find((each) => each.id === id) ?? channels[0])?.name ?? '';
  return (
    <div className="flex flex-col divide-y divide-line rounded-xl border border-line">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-60 flex-1">
          <Switch id="discord-summary" label={t('discord.shareSummary')} hint={t('discord.shareSummaryHint', { name: nameOf(summaryChannelId) })} checked={shareSummary} disabled={saving} onCheckedChange={(checked) => onSave({ shareSummary: checked })} />
        </div>
        <ChannelChoice channels={channels} value={summaryChannelId} label={t('discord.summaryChannel')} onChange={(id) => onSave({ summaryChannelId: id })} />
      </div>
      <div className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-60 flex-1">
            <Switch id="discord-winners" label={t('discord.shareWinners')} hint={t('discord.shareWinnersHint', { name: nameOf(winnerChannelId) })} checked={shareWinners} disabled={saving} onCheckedChange={(checked) => onSave({ shareWinners: checked })} />
          </div>
          <ChannelChoice channels={channels} value={winnerChannelId} label={t('discord.winnerChannel')} onChange={(id) => onSave({ winnerChannelId: id })} />
        </div>
        {shareWinners && (
          <Field label={t('discord.winnerMessage')} htmlFor="discord-winner-message" hint={t('discord.winnerMessageHint')}>
            <Input
              id="discord-winner-message"
              value={message}
              maxLength={MAX_WINNER_MESSAGE_LENGTH}
              placeholder={t('discord.winnerPlaceholder')}
              onChange={(event) => setMessage(event.target.value)}
              onBlur={() => { if (message !== (winnerMessage ?? '')) onSave({ winnerMessage: message }); }}
            />
          </Field>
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

const Node = ({ label, className, children }: { label: string; className: string; children: ReactNode }) => (
  <div className="flex flex-col items-center gap-1.5">
    <span className={cn('grid size-13 place-items-center rounded-2xl text-xl font-bold', className)}>{children}</span>
    <span className="text-xs text-fg-muted">{label}</span>
  </div>
);

const wire = <span className="mb-5 flex-1 border-t-2 border-dashed border-line-strong" aria-hidden />;

export const DiscordPage = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const { showToast } = useToast();
  const discord = useDiscord(channel.id);
  const write = useChannelWrite(channel.id, 'discord', discordSchema);
  const channels = discord.data?.channels ?? [];

  const failed = (error: unknown) => showToast({ tone: 'error', title: explainError(error) });
  const save = (body: SaveDiscord) => write.mutate({ path: channelPath(channel.id, 'discord'), method: 'PUT', body: { ...body, language: currentLanguage() } }, { onError: failed });
  const test = async () => {
    try {
      for (const { id } of channels) {
        await apiRequest(channelPath(channel.id, 'discord', 'test'), undefined, { method: 'POST', body: { channelId: id, message: t('discord.testMessage') } });
      }
      showToast({ tone: 'success', title: t('discord.testSent') });
    } catch (error) {
      failed(error);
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
              <div className="flex max-w-xl flex-col gap-5 p-5 sm:p-6">
                <div className="flex items-center gap-3">
                  <Node label={t('discord.yourStream')} className="bg-twitch/15 text-twitch"><Zap aria-hidden /></Node>
                  {wire}
                  <Node label="RungeBot" className="bg-accent-soft text-accent">R</Node>
                  {wire}
                  <Node label={t('discord.yourDiscord')} className="bg-sky-400/15 text-sky-400"><MessageSquare aria-hidden /></Node>
                </div>
                <ol className="m-0 flex list-none flex-col gap-2 p-0">
                  {(['open', 'copy', 'paste'] as const).map((step, index) => (
                    <li key={step} className="flex items-center gap-3 text-sm text-fg-soft">
                      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-bold text-accent">{index + 1}</span>
                      {t(`discord.steps.${step}`)}
                    </li>
                  ))}
                </ol>
                <ConnectDiscordForm channelId={channel.id} />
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
                <div className="flex flex-wrap items-center gap-3">
                  {channels.map(({ id, name }) => (
                    <span key={id} className="inline-flex items-center gap-2 rounded-lg border border-line-strong bg-raised py-1 pr-1 pl-3 text-sm font-semibold text-fg">
                      <span className="size-2 rounded-full bg-ok-dot" aria-hidden />
                      <Hash className="size-3.5 text-fg-muted" aria-hidden />{name}
                      <ConfirmButton
                        iconOnly
                        label={t('discord.removeLabel', { name })}
                        question={t('discord.removeQuestion', { name })}
                        pending={write.isPending}
                        onConfirm={() => write.mutate({ path: channelPath(channel.id, 'discord', 'channels', String(id)), method: 'DELETE' }, { onError: failed })}
                      />
                    </span>
                  ))}
                  <AddDiscordChannel channelId={channel.id} label={t('discord.newChannel')} />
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
