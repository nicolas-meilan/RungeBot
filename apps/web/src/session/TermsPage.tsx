import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ExternalAnchor } from '../about/AboutPage';
import { LEGAL_VERSION, legalPageUrl } from '../about/aboutInfo';
import { AuthCard, AuthLayout } from '../ui/AuthLayout';
import { Button } from '../ui/Button';
import { Checkbox } from '../ui/form';
import { LOGO_URL } from '../ui/logo';
import { ErrorMessage } from '../ui/messages';
import { Switch } from '../ui/Switch';
import { LogoutButton } from './LogoutButton';
import { useAcceptTerms } from './session';

/**
 * Each account accepts the terms of use and the privacy policy at its first login, and again when they change
 * (LEGAL_VERSION). Beside them, the notice of the anonymous statistics with their switch, on by default.
 */
export const TermsPage = ({ acceptedVersion, shareStats }: { acceptedVersion: string | null; shareStats: boolean }) => {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [accepted, setAccepted] = useState(false);
  const [share, setShare] = useState(shareStats);
  const accept = useAcceptTerms();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (accepted) accept.mutate({ version: LEGAL_VERSION, shareStats: share });
  };

  return (
    <AuthLayout>
      <AuthCard>
        <form className="flex flex-col gap-6" onSubmit={submit} aria-labelledby="terms-title">
          <div className="flex flex-col items-center gap-4 text-center">
            <img className="size-24 object-contain drop-shadow-[0_10px_30px_rgba(145,70,255,0.45)]" src={LOGO_URL} alt="" />
            <div>
              <h1 id="terms-title" className="m-0 text-2xl font-bold tracking-tight">{t(acceptedVersion ? 'terms.updatedTitle' : 'terms.title')}</h1>
              <p className="mt-2 mb-0 text-sm text-fg-muted">{t(acceptedVersion ? 'terms.updatedSubtitle' : 'terms.subtitle')}</p>
            </div>
          </div>
          <div className="flex flex-col gap-1 text-sm">
            <ExternalAnchor href={legalPageUrl('terms', i18n.resolvedLanguage)}>{t('about.terms')}</ExternalAnchor>
            <ExternalAnchor href={legalPageUrl('privacy', i18n.resolvedLanguage)}>{t('about.privacy')}</ExternalAnchor>
          </div>
          <Checkbox checked={accepted} onChange={(event) => setAccepted(event.target.checked)}>{t('terms.accept')}</Checkbox>
          <div className="rounded-xl border border-line bg-bg/40 p-4">
            <Switch id={`${id}-share`} checked={share} onCheckedChange={setShare} label={t('terms.shareLabel')} hint={t('terms.shareHint')} />
          </div>
          <ErrorMessage error={accept.error} />
          <div className="flex flex-col gap-2.5">
            <Button type="submit" variant="primary" size="lg" disabled={!accepted || accept.isPending}>{t('terms.continue')}</Button>
            <LogoutButton />
          </div>
        </form>
      </AuthCard>
    </AuthLayout>
  );
};
