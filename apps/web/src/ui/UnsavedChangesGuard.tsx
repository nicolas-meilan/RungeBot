import * as Dialog from '@radix-ui/react-dialog';
import { useBlocker } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Button } from './Button';

let allowNext = false;
/** Lets a successful save navigate before React has rendered the updated clean state. */
export const allowNextUnsavedNavigation = () => { allowNext = true; };

/** Blocks leaving a changed form, while allowing the documentation detour. */
export const UnsavedChangesGuard = ({ dirty, onDiscard }: { dirty: boolean; onDiscard?: () => void }) => {
  const { t } = useTranslation();
  const blocker = useBlocker({ withResolver: true, shouldBlockFn: ({ next }) => {
    if (allowNext) { allowNext = false; return false; }
    return dirty && !next.pathname.startsWith('/docs');
  } });
  if (blocker.status !== 'blocked') return null;
  return (
    <Dialog.Root open>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content role="alertdialog" className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line bg-surface p-6 shadow-pop outline-none">
          <Dialog.Title className="m-0 text-base font-semibold text-fg">{t('unsaved.title')}</Dialog.Title>
          <Dialog.Description className="mt-2 mb-5 text-sm text-fg-muted">{t('unsaved.description')}</Dialog.Description>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => blocker.reset()}>{t('unsaved.keepEditing')}</Button>
            <Button variant="dangerSolid" onClick={() => { onDiscard?.(); blocker.proceed(); }}>{t('unsaved.discard')}</Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
