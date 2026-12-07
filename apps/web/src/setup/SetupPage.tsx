import { Navigate } from '@tanstack/react-router';
import { Check } from 'lucide-react';
import type { Session } from '@runge-bot/contracts/session';
import { useTranslation } from 'react-i18next';
import { Shell } from '../layout/Shell';
import { Card } from '../ui/Card';
import { cn } from '../ui/cn';
import { PageHeader } from '../ui/layout';
import { Alert } from '../ui/messages';
import { TwitchLoginLink } from '../ui/TwitchButton';
import { BotLoginForm } from './BotLoginForm';
import { getAccountLoginUrl, ownChannel, useLoginError } from './setup';

const SETUP_PATH = '/setup';

/** Why the last login failed, as the server sent it back. */
export const LoginErrorNotice = () => {
  const error = useLoginError();
  return error ? <Alert>{error}</Alert> : null;
};

/** The two steps, the done ones checked. */
const Steps = ({ current }: { current: 1 | 2 }) => {
  const { t } = useTranslation();
  return (
  <ol className="m-0 mb-2 flex list-none items-center gap-3 p-0 text-[13px]" aria-label={t('setup.stepOf', { step: current })}>
    {[t('setup.connectTitle'), t('setup.botTitle')].map((label, index) => {
      const step = index + 1;
      const done = step < current;
      return (
        <li key={label} className="flex items-center gap-3">
          {index > 0 && <span className={cn('h-px w-8', done || step === current ? 'bg-accent' : 'bg-line-strong')} aria-hidden />}
          <span className={cn('flex items-center gap-2 font-medium', step === current ? 'text-fg' : 'text-fg-muted')}>
            <span
              className={cn(
                'grid size-6 place-items-center rounded-full text-xs font-bold',
                done ? 'bg-accent text-on-accent' : step === current ? 'border-2 border-accent text-accent' : 'border border-line-strong',
              )}
              aria-hidden
            >
              {done ? <Check className="size-3.5" /> : step}
            </span>
            {label}
          </span>
        </li>
      );
    })}
  </ol>
  );
};

/**
 * Adds the person's channel: first their own account logs in as the broadcaster, then the bot (their
 * account or another). Each login goes to Twitch and comes back here; once the channel is ready, the
 * bot starts it and this page opens the channel. A channel whose broadcaster lost their tokens goes
 * back to the first step.
 */
export const SetupPage = ({ session }: { session: Session }) => {
  const { t } = useTranslation();
  const channel = ownChannel(session);
  const connected = channel?.broadcasterConnected ? channel : undefined;
  if (channel?.ready) return <Navigate to="/channels/$channelId" params={{ channelId: String(channel.id) }} replace />;

  return (
    <Shell session={session}>
      <div className="max-w-2xl">
        <PageHeader titleId="setup-title" title={t('setup.title')} description={t('setup.description')} />
        <Card aria-labelledby="setup-title">
          <Steps current={connected ? 2 : 1} />
          <LoginErrorNotice />
          {connected ? (
            <div className="flex flex-col gap-3">
              <span className="text-xs font-semibold tracking-wider text-fg-muted uppercase">{t('setup.stepOf', { step: 2 })}</span>
              <h2 className="m-0 text-lg font-semibold">{t('setup.botTitle')}</h2>
              <p className="m-0 text-sm text-fg-muted">{t('setup.botText', { channel: connected.name })}</p>
              <BotLoginForm channel={connected} returnTo={SETUP_PATH} />
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              <span className="text-xs font-semibold tracking-wider text-fg-muted uppercase">{t('setup.stepOf', { step: 1 })}</span>
              <h2 className="m-0 text-lg font-semibold">{t('setup.connectTitle')}</h2>
              <p className="m-0 text-sm text-fg-muted">{t('setup.connectText', { login: session.user.login })}</p>
              <div className="pt-2">
                <TwitchLoginLink href={getAccountLoginUrl({ role: 'broadcaster', username: session.user.login, returnTo: SETUP_PATH })}>
                  {t('setup.connectButton')}
                </TwitchLoginLink>
              </div>
            </div>
          )}
        </Card>
      </div>
    </Shell>
  );
};
