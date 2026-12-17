import { AlertCircle, CheckCircle2, LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import i18n from '../i18n';
import { isApiError } from '../api/apiClient';
import { translateServerError } from '../api/serverErrors';
import { cn } from './cn';

/** The message of a failed request: the server's (the same the chat shows) or a generic one. */
export const errorMessage = (error: unknown): string => (
  isApiError(error) ? error.message : i18n.t('errors.unreachable')
);

/** Why something failed, in the person's language when the panel knows the message. A text goes as it is, unless it is one of those. */
export const explainError = (error: unknown): string => translateServerError(typeof error === 'string' ? error : errorMessage(error));

/** An error for the person (role alert). */
export const Alert = ({ children, className }: { children: ReactNode; className?: string }) => (
  <p role="alert" className={cn('m-0 flex items-start gap-2.5 rounded-lg border border-error/25 bg-error-soft px-3.5 py-2.5 text-sm text-error', className)}>
    <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
    <span>{children}</span>
  </p>
);

export const ErrorMessage = ({ error }: { error: unknown }) => (
  error ? <Alert>{errorMessage(error)}</Alert> : null
);

/** What went right (role status). */
export const Success = ({ children }: { children: ReactNode }) => (
  <p role="status" className="m-0 inline-flex items-center gap-2 text-sm text-ok">
    <CheckCircle2 className="size-4 shrink-0" aria-hidden />
    <span>{children}</span>
  </p>
);

export const Loading = ({ label }: { label?: string }) => {
  const { t } = useTranslation();
  return (
    <p role="status" className="m-0 inline-flex items-center gap-2.5 text-sm text-fg-muted">
      <LoaderCircle className="size-4 animate-spin" aria-hidden />
      <span>{label ?? t('common.loading')}</span>
    </p>
  );
};
