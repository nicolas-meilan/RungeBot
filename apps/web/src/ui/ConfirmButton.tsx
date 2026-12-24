import * as Dialog from '@radix-ui/react-dialog';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from './Button';
import { cn } from './cn';

/** The question and its two answers. */
const Confirmation = ({ question, onConfirm, onCancel, className }: {
  question: string;
  onConfirm: () => void;
  onCancel: () => void;
  className?: string;
}) => {
  const { t } = useTranslation();
  return (
    <span
      className={cn('inline-flex flex-wrap items-center gap-2 rounded-lg border border-error/30 bg-error-soft px-2.5 py-1.5 text-xs text-fg-soft', className)}
      role="group"
      aria-label={question}
    >
      <span className="max-w-72">{question}</span>
      <Button variant="dangerSolid" size="sm" onClick={onConfirm}>{t('common.confirm')}</Button>
      <Button variant="ghost" size="sm" onClick={onCancel}>{t('common.cancel')}</Button>
    </span>
  );
};

/**
 * A destructive action in two steps: the button asks, and only "Confirm" runs it. `label` names
 * the action for screen readers (for example "Delete !hola").
 */
export const ConfirmButton = ({ children, label, question, onConfirm, pending = false, size = 'sm', icon = true, iconOnly = false, modal = false }: {
  children?: string;
  label: string;
  question: string;
  onConfirm: () => void;
  pending?: boolean;
  size?: 'sm' | 'md';
  /** The trash icon before the text. */
  icon?: boolean;
  /** Only the trash icon, named by `label`; the question opens under it (rows of a table). */
  iconOnly?: boolean;
  /** The question opens in a centered dialog. Without `iconOnly` the button is only its text, quieter than the ones of each row. */
  modal?: boolean;
}) => {
  const { t } = useTranslation();
  const [asking, setAsking] = useState(false);
  const confirm = () => {
    setAsking(false);
    onConfirm();
  };
  const cancel = () => setAsking(false);

  if (modal) {
    return (
      <Dialog.Root>
        <Dialog.Trigger asChild>
          {iconOnly
            ? <Button variant="danger" size="iconSm" aria-label={label} title={label} disabled={pending}><Trash2 aria-hidden /></Button>
            : <Button variant="ghost" size="sm" aria-label={label} disabled={pending}>{children}</Button>}
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" />
          <Dialog.Content role="alertdialog" className="fixed top-1/2 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-line bg-surface p-6 shadow-pop outline-none">
            <Dialog.Title className="m-0 text-base font-semibold text-fg">{question}</Dialog.Title>
            <div className="mt-6 flex justify-end gap-2">
              <Dialog.Close asChild><Button variant="secondary">{t('common.cancel')}</Button></Dialog.Close>
              <Dialog.Close asChild><Button variant="dangerSolid" onClick={onConfirm} disabled={pending}>{t('common.confirm')}</Button></Dialog.Close>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }
  if (iconOnly) {
    return (
      <span className="relative inline-flex">
        <Button
          variant="danger"
          size="iconSm"
          className={cn(asking && 'border-error/60 bg-error-soft')}
          aria-label={label}
          aria-expanded={asking}
          title={label}
          onClick={() => setAsking(!asking)}
          disabled={pending}
        >
          <Trash2 aria-hidden />
        </Button>
        {asking && (
          <Confirmation
            question={question}
            onConfirm={confirm}
            onCancel={cancel}
            className="absolute top-full right-0 z-20 mt-1.5 w-max max-w-[min(22rem,80vw)] bg-raised shadow-pop"
          />
        )}
      </span>
    );
  }
  if (!asking) {
    return (
      <Button variant="danger" size={size} aria-label={label} onClick={() => setAsking(true)} disabled={pending}>
        {icon && <Trash2 aria-hidden />}
        {children ?? t('common.delete')}
      </Button>
    );
  }
  return <Confirmation question={question} onConfirm={confirm} onCancel={cancel} />;
};
