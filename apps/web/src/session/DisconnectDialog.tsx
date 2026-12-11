import * as Dialog from '@radix-ui/react-dialog';
import { Unplug } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/Button';
import { cn } from '../ui/cn';
import { ErrorMessage } from '../ui/messages';
import { useDisconnectAccount } from './session';

/**
 * Asks before disconnecting the account from RungeBot: its Twitch access is revoked, its tokens and
 * every panel session of it are deleted, and the bot leaves its channels until it logs in again.
 */
export const DisconnectButton = ({ className, labelClassName, showTitle = false }: {
  className?: string;
  /** Classes for the text, such as hiding it visually while the menu is collapsed. */
  labelClassName?: string;
  /** Shows the label as a tooltip, for when the text is hidden. */
  showTitle?: boolean;
}) => {
  const { t } = useTranslation();
  const disconnect = useDisconnectAccount();
  const [open, setOpen] = useState(false);

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { setOpen(next); if (!next) disconnect.reset(); }}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          className={cn('flex w-fit cursor-pointer items-center gap-2 border-0 bg-transparent px-1 text-xs text-fg-muted hover:text-error', className)}
          title={showTitle ? t('shell.disconnect.action') : undefined}
          disabled={disconnect.isPending}
        >
          <Unplug className="size-3.5" aria-hidden />
          <span className={labelClassName}>{t('shell.disconnect.action')}</span>
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" />
        <Dialog.Content
          role="alertdialog"
          aria-describedby="account-disconnect-confirmation"
          className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line bg-surface p-6 shadow-pop outline-none"
        >
          <Dialog.Title className="m-0 text-lg font-semibold text-fg">{t('shell.disconnect.confirmationTitle')}</Dialog.Title>
          <Dialog.Description id="account-disconnect-confirmation" className="mt-2 mb-0 text-sm text-fg-muted">
            {t('shell.disconnect.confirmationText')}
          </Dialog.Description>
          {disconnect.isError && <div className="mt-4"><ErrorMessage error={disconnect.error} /></div>}
          <div className="mt-6 flex justify-end gap-2">
            <Dialog.Close asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </Dialog.Close>
            {/* It stays open until the answer: on success the session ends and the login replaces the panel. */}
            <Button variant="dangerSolid" onClick={() => disconnect.mutate()} disabled={disconnect.isPending}>
              {t('shell.disconnect.confirm')}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
