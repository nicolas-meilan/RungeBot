import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ArrowLeft, CodeXml, ExternalLink, Globe, HandHeart, Mail, MessageCircle, Scale, ShieldCheck } from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { healthSchema } from '@runge-bot/contracts/session';
import { CopyButton } from '../docs/shared';
import { getDesktopBridge } from '../desktop/desktopBridge';
import { AuthCard, AuthLayout } from '../ui/AuthLayout';
import { LOGO_URL } from '../ui/logo';
import { AccountStatsSwitch } from '../telemetry/StatsSettings';
import { ABOUT, legalPageUrl } from './aboutInfo';

/** The installed version: the app's (desktop), or the one the server answers in /health (browser). */
const useVersion = (): string | undefined => {
  const bridge = getDesktopBridge();
  const health = useQuery({
    queryKey: ['health'],
    enabled: !bridge,
    queryFn: async () => {
      const response = await fetch('/health');
      if (!response.ok) throw new Error(`GET /health answered ${response.status}`);
      return healthSchema.parse(await response.json());
    },
  });
  return bridge?.version ?? health.data?.version;
};

export const ExternalAnchor = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 break-all">
    {children}
    <ExternalLink className="size-3.5 shrink-0" aria-hidden />
  </a>
);

const Row = ({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) => (
  <div className="flex items-start gap-3">
    <span className="mt-0.5 text-fg-muted [&_svg]:size-[18px]">{icon}</span>
    <div className="flex min-w-0 flex-col gap-1">
      <span className="text-xs font-semibold tracking-wider text-fg-muted uppercase">{label}</span>
      <div className="text-sm text-fg">{children}</div>
    </div>
  </div>
);

/** The ways to donate: PayPal, then the Mercado Pago alias (with a copy button). */
export const DonationOptions = () => {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-2">
      <ExternalAnchor href={ABOUT.payPalUrl}>PayPal</ExternalAnchor>
      <span className="flex flex-wrap items-center gap-1 text-accent">
        {t('about.mercadoPago')}:
        <span className="inline-flex items-center gap-1 whitespace-nowrap">
          <code className="font-mono text-accent">{ABOUT.mercadoPagoAlias}</code>
          <CopyButton text={ABOUT.mercadoPagoAlias} what={t('about.mercadoPagoAlias')} className="text-accent hover:text-accent" />
        </span>
      </span>
    </div>
  );
};

/** Name, version, website, community, contact, repository, donations, license, terms, and privacy: the page and the panel's dialog show it. */
export const AboutContent = ({ titleId, wrapTitle = (title) => title }: {
  titleId: string;
  /** Wraps the heading, as a dialog does to name itself after it. */
  wrapTitle?: (title: ReactElement) => ReactNode;
}) => {
  const { t, i18n } = useTranslation();
  const version = useVersion();
  return (
    <>
      <div className="flex flex-col items-center gap-2 text-center">
        <img className="size-24 object-contain drop-shadow-[0_6px_18px_rgba(145,70,255,0.4)]" src={LOGO_URL} alt="" />
        {wrapTitle(<h1 id={titleId} className="m-0 text-2xl font-bold tracking-tight">{ABOUT.name}</h1>)}
        <p className="m-0 text-sm text-fg-muted">
          {version ? t('about.version', { version }) : t('about.versionUnknown')}
        </p>
      </div>
      <div className="flex flex-col gap-4">
        <Row icon={<Globe aria-hidden />} label={t('about.website')}>
          <ExternalAnchor href={ABOUT.homeUrl}>{ABOUT.homeUrl.replace('https://', '').replace(/\/$/, '')}</ExternalAnchor>
        </Row>
        <Row icon={<MessageCircle aria-hidden />} label={t('about.community')}>
          <ExternalAnchor href={ABOUT.discordUrl}>Discord</ExternalAnchor>
        </Row>
        <Row icon={<Mail aria-hidden />} label={t('about.contact')}>
          <a href={`mailto:${ABOUT.contactEmail}`} className="break-all">{ABOUT.contactEmail}</a>
        </Row>
        <Row icon={<CodeXml aria-hidden />} label={t('about.repository')}>
          <ExternalAnchor href={ABOUT.repositoryUrl}>{ABOUT.repositoryUrl.replace('https://', '')}</ExternalAnchor>
        </Row>
        <Row icon={<HandHeart aria-hidden />} label={t('about.donations')}>
          <DonationOptions />
        </Row>
        <Row icon={<Scale aria-hidden />} label={t('about.license')}>
          <ExternalAnchor href={ABOUT.licenseUrl}>{ABOUT.license}</ExternalAnchor>
        </Row>
        <Row icon={<ShieldCheck aria-hidden />} label={t('about.legal')}>
          <div className="flex flex-col gap-1">
            <ExternalAnchor href={legalPageUrl('terms', i18n.resolvedLanguage)}>{t('about.terms')}</ExternalAnchor>
            <ExternalAnchor href={legalPageUrl('privacy', i18n.resolvedLanguage)}>{t('about.privacy')}</ExternalAnchor>
          </div>
        </Row>
        <AccountStatsSwitch />
      </div>
    </>
  );
};

/** About as a page: public, so it opens without a session too (with one, the panel shows it as a dialog). */
export const AboutPage = () => {
  const { t } = useTranslation();
  return (
    <AuthLayout>
      <AuthCard aria-labelledby="about-title">
        <Link to="/" className="inline-flex items-center gap-1.5 self-start text-sm text-fg-muted no-underline hover:text-fg">
          <ArrowLeft className="size-4" aria-hidden />
          {t('about.back')}
        </Link>
        <AboutContent titleId="about-title" />
      </AuthCard>
    </AuthLayout>
  );
};
