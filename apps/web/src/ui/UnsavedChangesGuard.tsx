import * as Dialog from '@radix-ui/react-dialog';
import { useBlocker } from '@tanstack/react-router';
import { useEffect, useId, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { DesktopBridge } from '@runge-bot/contracts/desktop';
import { getDesktopBridge } from '../desktop/desktopBridge';
import { Button } from './Button';

let allowNext = false;
/** Lets a successful save navigate before React has rendered the updated clean state. */
export const allowNextUnsavedNavigation = () => { allowNext = true; };

/**
 * The desktop app's X: the guards with unsaved changes (a page may have more than one form), and whether the X was
 * clicked while there were any. Only the first of them shows the dialog.
 */
const dirtyGuards = new Set<string>();
let closeRequested = false;
let listeningTo: DesktopBridge | undefined;
const listeners = new Set<() => void>();
const notify = () => { listeners.forEach((listener) => listener()); };
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

const syncDesktop = () => {
  const bridge = getDesktopBridge();
  if (!bridge) return;
  if (listeningTo !== bridge) {
    listeningTo = bridge;
    bridge.onCloseRequested(() => {
      if (listeningTo !== bridge) return;
      // Nothing left to lose (saved meanwhile): close at once.
      if (!dirtyGuards.size) { void bridge.confirmClose(); return; }
      closeRequested = true;
      notify();
    });
  }
  void bridge.setUnsavedChanges(dirtyGuards.size > 0);
};

const setGuardDirty = (id: string, dirty: boolean) => {
  if (dirty === dirtyGuards.has(id)) return;
  if (dirty) dirtyGuards.add(id);
  else dirtyGuards.delete(id);
  if (!dirtyGuards.size) closeRequested = false;
  syncDesktop();
  notify();
};

const answerClose = (leave: boolean) => {
  closeRequested = false;
  notify();
  if (leave) void getDesktopBridge()?.confirmClose();
};

const LeaveDialog = ({ onStay, onLeave }: { onStay: () => void; onLeave: () => void }) => {
  const { t } = useTranslation();
  return (
    <Dialog.Root open>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
        <Dialog.Content role="alertdialog" className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line bg-surface p-6 shadow-pop outline-none">
          <Dialog.Title className="m-0 text-base font-semibold text-fg">{t('unsaved.title')}</Dialog.Title>
          <Dialog.Description className="mt-2 mb-5 text-sm text-fg-muted">{t('unsaved.description')}</Dialog.Description>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onStay}>{t('unsaved.keepEditing')}</Button>
            <Button variant="dangerSolid" onClick={onLeave}>{t('unsaved.discard')}</Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};

/**
 * Blocks leaving a changed form, while allowing the documentation detour. In a browser, closing the tab with changes
 * gets the browser's own warning; in the desktop app, the window's X shows the same dialog as a navigation.
 */
export const UnsavedChangesGuard = ({ dirty, onDiscard }: { dirty: boolean; onDiscard?: () => void }) => {
  const id = useId();
  const blocker = useBlocker({
    withResolver: true,
    enableBeforeUnload: () => dirty,
    shouldBlockFn: ({ current, next }) => {
      if (allowNext) { allowNext = false; return false; }
      // A link to this same page leaves nothing behind.
      return dirty && next.pathname !== current.pathname && !next.pathname.startsWith('/docs');
    },
  });
  useEffect(() => { setGuardDirty(id, dirty); }, [id, dirty]);
  useEffect(() => () => setGuardDirty(id, false), [id]);
  const askingClose = useSyncExternalStore(subscribe, () => closeRequested && dirtyGuards.values().next().value === id);

  if (blocker.status === 'blocked') {
    return <LeaveDialog onStay={() => blocker.reset()} onLeave={() => { onDiscard?.(); blocker.proceed(); }} />;
  }
  if (askingClose) {
    return <LeaveDialog onStay={() => answerClose(false)} onLeave={() => { onDiscard?.(); answerClose(true); }} />;
  }
  return null;
};
