import { Hash } from 'lucide-react';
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
import { useDiscord, type DiscordForm } from './useDiscord';

/**
 * "Also send to Discord" of a command or an event, with its own message and channel. Nothing shows until a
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
  const channels = discord.data?.channels ?? [];
  if (!channels.length && !form.discord) return null;
  const chosen = channels.find((each) => each.id === form.discordChannel) ?? channels[0];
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
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
            {chosen && (
              <div className="flex min-w-56 items-center gap-2">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent"><Hash className="size-4" aria-hidden /></span>
                {channels.length > 1 ? (
                  <Select
                    aria-label={t('discord.channel')}
                    value={String(chosen.id)}
                    onValueChange={(value) => onChange('discordChannel', Number(value))}
                    options={channels.map((each) => ({ value: String(each.id), label: each.name }))}
                  />
                ) : <span className="text-sm font-semibold text-fg">{chosen.name}</span>}
              </div>
            )}
            {channel.access === 'broadcaster' && (
              <AddDiscordChannel
                channelId={channel.id}
                label={t('discord.newChannel')}
                className="ml-auto"
                onConnected={({ channels: saved }) => onChange('discordChannel', saved[saved.length - 1]?.id ?? 0)}
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
};
