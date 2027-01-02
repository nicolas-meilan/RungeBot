import { Hash, TriangleAlert } from 'lucide-react';
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useCurrentChannel } from '../../channel/currentChannel';
import { TemplateHelp, useTemplateField } from '../../docs/TemplateHelp';
import type { TemplateContext } from '../../docs/model';
import type { ReferenceEntry } from '../../docs/reference';
import { Checkbox, Field } from '../../ui/form';
import { Select } from '../../ui/Select';
import type { PreviewTemplate } from '@runge-bot/contracts/channels';
import { TemplateAssist } from '../template/TemplateAssist';
import { TemplateField } from '../template/TemplateField';
import { AddDiscordChannel } from './AddDiscordChannel';
import { findDiscordChannel, useDiscord, useDiscordProblem, type DiscordForm } from './useDiscord';

/**
 * "Send to Discord" of a command or an event, with its own message and channel. Nothing shows until a
 * Discord channel is connected.
 */
export const DiscordFields = ({ form, onChange, contexts, eventVariables, preview }: {
  form: DiscordForm;
  onChange: <K extends keyof DiscordForm>(field: K, value: DiscordForm[K]) => void;
  contexts: TemplateContext[];
  eventVariables?: ReferenceEntry[];
  preview: PreviewTemplate;
}): ReactNode => {
  const { t } = useTranslation();
  const id = useId();
  const channel = useCurrentChannel();
  const discord = useDiscord(channel.id);
  const { field, target } = useTemplateField();
  const problem = useDiscordProblem(channel.id, form.discord ? { channelId: form.discordChannel, channelName: form.discordChannelName } : undefined);
  const channels = discord.data?.channels ?? [];
  if (!channels.length && !form.discord) return null;
  const chosen = findDiscordChannel(channels, { channelId: form.discordChannel, channelName: form.discordChannelName });
  const missing = !!discord.data && !chosen;
  const deleted = problem?.kind === 'deleted' ? problem.name : undefined;
  const choose = (id: number, saved = channels) => {
    onChange('discordChannel', id);
    onChange('discordChannelName', saved.find((each) => each.id === id)?.name ?? '');
  };
  return (
    <div className="flex flex-col gap-3">
      <Checkbox checked={form.discord} onChange={(event) => onChange('discord', event.target.checked)}>{t('discord.also')}</Checkbox>
      {form.discord && (
        <div className="flex flex-col gap-4 rounded-xl border border-line bg-bg/40 p-4">
          <Field
            label={t('discord.message')}
            htmlFor={`${id}-message`}
            labelAction={<TemplateHelp contexts={contexts} eventVariables={eventVariables} target={target} />}
            hint={t('discord.messageHint')}
          >
            <TemplateField ref={field} id={`${id}-message`} label={t('discord.message')} contexts={contexts} eventVariables={eventVariables} value={form.discordMessage} onChange={(value) => onChange('discordMessage', value)} />
          </Field>
          <TemplateAssist inDiscord channelId={channel.id} input={{ ...preview, text: form.discordMessage }} target={target} onFix={(text) => onChange('discordMessage', text)} />
          <div className="flex flex-col gap-2 border-t border-line pt-3">
            {(missing || deleted) && (
              <p className="m-0 flex items-start gap-2 text-sm text-fg-soft">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
                {deleted ? t('discord.deleted', { name: deleted })
                  : form.discordChannelName ? t('discord.notConnected', { name: form.discordChannelName }) : t('discord.notConnectedAny')}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3">
              {channels.length > 0 && (
                <div className="flex min-w-56 items-center gap-2">
                  <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent"><Hash className="size-4" aria-hidden /></span>
                  {channels.length > 1 || missing ? (
                    <Select
                      aria-label={t('discord.channel')}
                      value={chosen ? String(chosen.id) : ''}
                      placeholder={t('discord.chooseAnother')}
                      onValueChange={(value) => choose(Number(value))}
                      options={channels.map((each) => ({ value: String(each.id), label: each.name }))}
                    />
                  ) : <span className="text-sm font-semibold text-fg">{chosen!.name}</span>}
                </div>
              )}
              {channel.access === 'broadcaster' && (
                <AddDiscordChannel
                  key={form.discordChannelName}
                  channelId={channel.id}
                  label={deleted ? t('discord.connectNamed', { name: deleted }) : missing && form.discordChannelName ? t('discord.connectNamed', { name: form.discordChannelName }) : t('discord.newChannel')}
                  initialName={deleted ?? (missing ? form.discordChannelName : undefined)}
                  className="ml-auto"
                  onConnected={({ channels: saved }) => choose((deleted ? chosen : saved[saved.length - 1])?.id ?? 0, saved)}
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
