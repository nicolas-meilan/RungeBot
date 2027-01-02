import * as Dialog from '@radix-ui/react-dialog';
import { addDiscordChannelSchema, discordSchema, type Discord } from '@runge-bot/contracts/discord';
import { Plus, X } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { currentLanguage } from '../../i18n';
import { Button } from '../../ui/Button';
import { cn } from '../../ui/cn';
import { Field, Input } from '../../ui/form';
import { Alert, ErrorMessage } from '../../ui/messages';
import { channelPath, useChannelWrite } from '../resources';

/** The name and the webhook address of a Discord channel; in one line where there is room, if asked. */
export const ConnectDiscordForm = ({ channelId, inline = false, initialName = '', onConnected }: {
  channelId: string; inline?: boolean; initialName?: string; onConnected?: (discord: Discord) => void;
}) => {
  const { t } = useTranslation();
  const id = useId();
  const [name, setName] = useState(initialName);
  const [url, setUrl] = useState('');
  const [wrongUrl, setWrongUrl] = useState(false);
  const add = useChannelWrite(channelId, 'discord', discordSchema);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    // A dialog over an editor: its form is not the editor's.
    event.stopPropagation();
    const wrong = !addDiscordChannelSchema.shape.url.safeParse(url).success;
    setWrongUrl(wrong);
    if (wrong) return;
    add.mutate(
      { path: channelPath(channelId, 'discord', 'channels'), method: 'POST', body: { name, url, language: currentLanguage() } },
      { onSuccess: (discord) => { setName(''); setUrl(''); onConnected?.(discord); } },
    );
  };
  return (
    <form className={cn('grid gap-4', inline && 'items-end gap-x-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]')} onSubmit={submit}>
      <Field label={t('discord.name')} htmlFor={`${id}-name`}>
        <Input id={`${id}-name`} value={name} placeholder={t('discord.namePlaceholder')} maxLength={100} onChange={(event) => setName(event.target.value)} required />
      </Field>
      <Field label={t('discord.url')} htmlFor={`${id}-url`} >
        <Input id={`${id}-url`} type="password" autoComplete="off" value={url} placeholder="https://discord.com/api/webhooks/…" onChange={(event) => setUrl(event.target.value)} required />
      </Field>
      <p className={cn('m-0 -mt-2 text-xs text-fg-muted', inline && 'lg:col-span-3 lg:row-start-2')}>{t('discord.urlHint')}</p>
      {wrongUrl && <Alert>{t('discord.wrongUrl')}</Alert>}
      <ErrorMessage error={add.error} />
      <Button type="submit" variant="primary" disabled={add.isPending}>{t('discord.connect')}</Button>
    </form>
  );
};

/** A link that opens the form over the page, so nothing being written there is lost. */
export const AddDiscordChannel = ({ channelId, label, className, initialName, onConnected }: {
  channelId: string; label: string; className?: string; initialName?: string; onConnected?: (discord: Discord) => void;
}) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button type="button" className={cn('inline-flex cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-sm font-semibold text-accent hover:underline', className)}>
          <Plus className="size-4" aria-hidden />{label}
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line bg-surface p-5 shadow-pop outline-none" aria-describedby={undefined}>
          <div className="mb-4 flex items-center justify-between gap-3">
            <Dialog.Title className="m-0 text-lg font-semibold text-fg">{label}</Dialog.Title>
            <Dialog.Close asChild><Button variant="ghost" size="iconSm" aria-label={t('common.close')}><X aria-hidden /></Button></Dialog.Close>
          </div>
          <ConnectDiscordForm channelId={channelId} initialName={initialName} onConnected={(discord) => { setOpen(false); onConnected?.(discord); }} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
