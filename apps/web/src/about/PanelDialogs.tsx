import * as Dialog from '@radix-ui/react-dialog';
import { Heart, X } from 'lucide-react';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/Button';
import { cn } from '../ui/cn';
import { AboutContent, DonationOptions } from './AboutPage';

type PanelDialog = 'about' | 'donations';

const OpenPanelDialogContext = createContext<(dialog: PanelDialog) => void>(() => undefined);

/** Opens About or Donations over whatever page is showing. */
export const useOpenPanelDialog = () => useContext(OpenPanelDialogContext);

const Modal = ({ open, onClose, titleId, children }: { open: boolean; onClose: () => void; titleId: string; children: ReactNode }) => {
  const { t } = useTranslation();
  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" />
        <Dialog.Content
          aria-labelledby={titleId}
          aria-describedby={undefined}
          className={cn(
            'fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-6',
            'overflow-y-auto rounded-2xl border border-line bg-surface p-6 shadow-pop outline-none',
          )}
        >
          <Dialog.Close asChild>
            <Button variant="ghost" size="iconSm" className="absolute top-3 right-3" aria-label={t('common.close')} title={t('common.close')}>
              <X aria-hidden />
            </Button>
          </Dialog.Close>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};

const DonationsContent = () => {
  const { t } = useTranslation();
  return (
    <>
      <div className="flex flex-col items-center gap-3 text-center">
        <span className="grid size-14 place-items-center rounded-2xl bg-red-500/10 text-red-500" aria-hidden>
          <Heart className="size-7 fill-current" />
        </span>
        <Dialog.Title id="donations-title" className="m-0 text-xl font-bold tracking-tight text-fg">{t('donations.title')}</Dialog.Title>
        <p className="m-0 text-sm text-fg-muted">{t('donations.text')}</p>
        <p className="m-0 text-sm text-fg-muted">{t('donations.thanks')}</p>
      </div>
      <div className="rounded-xl border border-line bg-raised p-4 text-sm">
        <DonationOptions />
      </div>
    </>
  );
};

/** Holds the About and Donations dialogs; any page below opens them with `useOpenPanelDialog`. */
export const PanelDialogsProvider = ({ children }: { children: ReactNode }) => {
  const [open, setOpen] = useState<PanelDialog | null>(null);
  const close = () => setOpen(null);
  return (
    <OpenPanelDialogContext.Provider value={setOpen}>
      {children}
      <Modal open={open === 'about'} onClose={close} titleId="about-dialog-title">
        <AboutContent titleId="about-dialog-title" wrapTitle={(title) => <Dialog.Title asChild>{title}</Dialog.Title>} />
      </Modal>
      <Modal open={open === 'donations'} onClose={close} titleId="donations-title">
        <DonationsContent />
      </Modal>
    </OpenPanelDialogContext.Provider>
  );
};

/** The red "Donate" button (on phones, its heart alone), as the landing's, at the end of each page's actions (and of the docs' header): opens the donations dialog. */
export const DonateButton = ({ size = 'md' }: { size?: 'sm' | 'md' }) => {
  const { t } = useTranslation();
  const openDialog = useOpenPanelDialog();
  return (
    <Button
      variant="secondary"
      size={size}
      className={cn(size === 'sm' ? 'max-sm:size-8' : 'max-sm:size-10', 'border-red-500/40 bg-red-500/10 text-red-500 max-sm:px-0 hover:border-red-500/70 hover:bg-red-500/20 hover:text-red-500')}
      onClick={() => openDialog('donations')}
    >
      <Heart className="fill-current" aria-hidden /><span className="max-sm:sr-only">{t('donations.open')}</span>
    </Button>
  );
};
