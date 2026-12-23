import { Link } from '@tanstack/react-router';
import { BookOpen, Clock, ListChecks, SquareTerminal, Zap } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AuthCard, AuthLayout } from '../ui/AuthLayout';
import { LOGO_URL } from '../ui/logo';
import { TwitchLoginLink } from '../ui/TwitchButton';
import { LoginErrorNotice } from '../setup/LoginErrorNotice';
import { getLoginUrl } from './session';

const FEATURES = [
  { icon: SquareTerminal, key: 'login.features.commands' },
  { icon: Zap, key: 'login.features.events' },
  { icon: Clock, key: 'login.features.timers' },
  { icon: ListChecks, key: 'login.features.lists' },
] as const;

/** The only way in: Twitch's login, coming back to the page the person was on. */
export const LoginPage = () => {
  const { t } = useTranslation();
  return (
  <AuthLayout>
    <AuthCard aria-labelledby="login-title">
      <div className="flex flex-col items-center gap-4 text-center">
        <img className="size-28 object-contain drop-shadow-[0_10px_30px_rgba(145,70,255,0.45)]" src={LOGO_URL} alt="" />
        <div>
          <h1 id="login-title" className="m-0 text-3xl font-bold tracking-tight">RungeBot</h1>
          <p className="mt-2 mb-0 text-[15px] text-fg-muted">{t('login.subtitle')}</p>
        </div>
      </div>
      <ul className="m-0 flex list-none flex-col gap-2.5 rounded-2xl border border-line bg-bg/60 p-4">
        {FEATURES.map(({ icon: Icon, key }) => (
          <li key={key} className="flex items-center gap-3 text-sm text-fg-soft">
            <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent" aria-hidden>
              <Icon className="size-4" />
            </span>
            {t(key)}
          </li>
        ))}
      </ul>
      <LoginErrorNotice />
      <TwitchLoginLink size="lg" className="w-full" href={getLoginUrl(`${window.location.pathname}${window.location.search}`)}>
        {t('login.button')}
      </TwitchLoginLink>
      <p className="m-0 text-center text-xs text-fg-muted">{t('login.footnote')}</p>
      <Link to="/docs" className="inline-flex items-center justify-center gap-2 text-sm text-accent no-underline hover:underline">
        <BookOpen className="size-4" aria-hidden />{t('docs.open')}
      </Link>
    </AuthCard>
  </AuthLayout>
  );
};
