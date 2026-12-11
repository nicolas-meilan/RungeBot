import * as Dialog from '@radix-ui/react-dialog';
import { Unplug } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/Button';
import { ErrorMessage } from '../ui/messages';
import { useDisconnectAccount, useSession } from './session';

const Column = ({ title, tone, items }: { title: string; tone: 'error' | 'ok'; items: string[] }) => (
  <div className="flex flex-col gap-1.5 rounded-xl border border-line-strong bg-raised p-3 text-sm text-fg">
    <span className={tone === 'error' ? 'text-xs font-semibold text-error' : 'text-xs font-semibold text-ok'}>{title}</span>
    {items.map((item) => <span key={item}>{item}</span>)}
  </div>
);

/**
 * Asks before disconnecting the account from RungeBot: its Twitch access is revoked, its tokens and every panel
 * session of it are deleted, and the bot leaves its channels until it logs in again. Opened from the account menu.
 */
export const DisconnectDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) => {
  const { t } = useTranslation();
  const disconnect = useDisconnectAccount();
  const user = useSession().data?.user;

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { onOpenChange(next); if (!next) disconnect.reset(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" />
        <Dialog.Content
          role="alertdialog"
          aria-describedby="account-disconnect-confirmation"
          className="fixed top-1/2 left-1/2 z-50 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-2xl border border-line bg-surface p-6 shadow-pop outline-none"
        >
          <div className="flex items-center gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-error-soft text-error [&_svg]:size-[22px]" aria-hidden>
              <Unplug />
            </span>
            <div className="min-w-0">
              <Dialog.Title className="m-0 text-lg font-semibold text-fg">{t('shell.disconnect.confirmationTitle')}</Dialog.Title>
              {user && <p className="m-0 truncate text-sm text-fg-muted">{user.username} · Twitch: {user.login}</p>}
            </div>
          </div>
          <Dialog.Description id="account-disconnect-confirmation" className="sr-only">
            {t('shell.disconnect.confirmationText')}
          </Dialog.Description>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <Column
              title={t('shell.disconnect.happensTitle')}
              tone="error"
              items={[t('shell.disconnect.happensAccess'), t('shell.disconnect.happensSessions'), t('shell.disconnect.happensBot')]}
            />
            <Column
              title={t('shell.disconnect.staysTitle')}
              tone="ok"
              items={[t('shell.disconnect.staysContent'), t('shell.disconnect.staysSettings'), t('shell.disconnect.staysLogin')]}
            />
          </div>
          {disconnect.isError && <ErrorMessage error={disconnect.error} />}
          <div className="flex justify-end gap-2">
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
