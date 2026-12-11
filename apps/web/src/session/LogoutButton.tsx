import * as Dialog from '@radix-ui/react-dialog';
import { LogOut } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/Button';
import { useLogout } from './session';

/** The confirmation of a logout: what goes inside its Dialog.Root. */
const LogoutConfirmation = () => {
  const { t } = useTranslation();
  const logout = useLogout();
  return (
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" />
      <Dialog.Content
        role="alertdialog"
        aria-describedby="logout-confirmation-description"
        className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line bg-surface p-6 shadow-pop outline-none"
      >
        <Dialog.Title className="m-0 text-lg font-semibold text-fg">{t('shell.logoutConfirmationTitle')}</Dialog.Title>
        <Dialog.Description id="logout-confirmation-description" className="mt-2 mb-0 text-sm text-fg-muted">
          {t('shell.logoutConfirmationText')}
        </Dialog.Description>
        <div className="mt-6 flex justify-end gap-2">
          <Dialog.Close asChild>
            <Button variant="secondary">{t('common.cancel')}</Button>
          </Dialog.Close>
          <Dialog.Close asChild>
            <Button variant="dangerSolid" onClick={() => logout.mutate()} disabled={logout.isPending}>
              {t('shell.confirmLogOut')}
            </Button>
          </Dialog.Close>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  );
};

/** Asks before ending the panel session. */
export const LogoutButton = ({ iconOnly = false }: { iconOnly?: boolean }) => {
  const { t } = useTranslation();
  return (
    <Dialog.Root>
      <Dialog.Trigger asChild>
        <Button
          variant="ghost"
          size={iconOnly ? 'icon' : 'md'}
          aria-label={iconOnly ? t('shell.logOut') : undefined}
          title={iconOnly ? t('shell.logOut') : undefined}
        >
          <LogOut aria-hidden />
          {!iconOnly && t('shell.logOut')}
        </Button>
      </Dialog.Trigger>
      <LogoutConfirmation />
    </Dialog.Root>
  );
};

/** The same confirmation, opened from somewhere else (the account menu). */
export const LogoutDialog = ({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) => (
  <Dialog.Root open={open} onOpenChange={onOpenChange}>
    <LogoutConfirmation />
  </Dialog.Root>
);
