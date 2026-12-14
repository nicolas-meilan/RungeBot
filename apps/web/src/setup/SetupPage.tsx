import { Navigate } from '@tanstack/react-router';
import type { Session } from '@runge-bot/contracts/session';
import { useTranslation } from 'react-i18next';
import { Shell } from '../layout/Shell';
import { Card } from '../ui/Card';
import { PageHeader } from '../ui/layout';
import { Alert } from '../ui/messages';
import { TwitchLoginLink } from '../ui/TwitchButton';
import { BotLoginForm } from './BotLoginForm';
import { getAccountLoginUrl, ownChannel, useLoginError } from './setup';
import { GuideLink, RecipeLink } from '../docs/GuideLink';

const SETUP_PATH = '/setup';

/** Why the last login failed, as the server sent it back. */
export const LoginErrorNotice = () => {
  const error = useLoginError();
  return error ? <Alert>{error}</Alert> : null;
};

/**
 * Finishes the person's channel: the panel login already connected it (it is the broadcaster login),
 * so only the bot (their account or another) is left. The login goes to Twitch and comes back here;
 * once the channel is ready, the bot starts it and this page opens the channel. A channel whose
 * broadcaster lost their tokens (or a session from before the panel login connected channels) asks
 * to connect it first.
 */
export const SetupPage = ({ session }: { session: Session }) => {
  const { t } = useTranslation();
  const channel = ownChannel(session);
  const connected = channel?.broadcasterConnected ? channel : undefined;
  if (channel?.ready) return <Navigate to="/channels/$channelId" params={{ channelId: String(channel.id) }} replace />;

  return (
    <Shell session={session}>
      <div className="max-w-2xl">
        <PageHeader titleId="setup-title" title={t('setup.title')} description={t('setup.description')} actions={<><GuideLink page="channel" section="bot" /><RecipeLink group="basics" /></>} />
        <Card aria-labelledby="setup-title">
          <LoginErrorNotice />
          {connected ? (
            <div className="flex flex-col gap-3">
              <h2 className="m-0 text-lg font-semibold">{t('setup.botTitle')}</h2>
              <p className="m-0 text-sm text-fg-muted">{t('setup.botText', { channel: connected.name })}</p>
              <BotLoginForm channel={connected} returnTo={SETUP_PATH} />
            </div>
          ) : (
            <div className="flex flex-col gap-3">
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
