import { Navigate } from '@tanstack/react-router';
import type { Session } from '@twitch-bot/contracts/session';
import { Shell } from '../layout/Shell';
import ui from '../ui/ui.module.css';
import { BotLoginForm } from './BotLoginForm';
import { getAccountLoginUrl, ownChannel, useLoginError } from './setup';
import styles from './Setup.module.css';

const SETUP_PATH = '/setup';

/** Why the last login failed, as the server sent it back. */
export const LoginErrorNotice = () => {
  const error = useLoginError();
  return error ? <p role="alert" className={ui.error}>{error}</p> : null;
};

/**
 * Adds the person's channel: first their own account logs in as the broadcaster, then the bot (their
 * account or another). Each login goes to Twitch and comes back here; once the channel is ready, the
 * bot starts it and this page opens the channel.
 */
export const SetupPage = ({ session }: { session: Session }) => {
  const channel = ownChannel(session);
  if (channel?.ready) return <Navigate to="/channels/$channelId" params={{ channelId: String(channel.id) }} replace />;

  return (
    <Shell session={session}>
      <section className={`${ui.card} ${ui.narrow}`} aria-labelledby="setup-title">
        <h1 id="setup-title" className={ui.cardTitle}>Add your channel</h1>
        <LoginErrorNotice />
        {channel ? (
          <div className={styles.steps}>
            <span className={styles.stepTag}>Step 2 of 2</span>
            <h2 className={ui.cardTitle}>Choose the bot</h2>
            <p className={ui.muted}>
              Your channel {channel.name} is connected. The bot is the account that writes in its chat.
            </p>
            <BotLoginForm channel={channel} returnTo={SETUP_PATH} />
          </div>
        ) : (
          <div className={styles.steps}>
            <span className={styles.stepTag}>Step 1 of 2</span>
            <h2 className={ui.cardTitle}>Connect your channel</h2>
            <p className={ui.muted}>
              Log in to Twitch as {session.user.login} to let the bot read your channel&apos;s events (follows,
              subscriptions, rewards) and manage it. Then you choose the bot.
            </p>
            <a
              className={ui.primary}
              href={getAccountLoginUrl({ role: 'broadcaster', username: session.user.login, returnTo: SETUP_PATH })}
            >
              Connect with Twitch
            </a>
          </div>
        )}
      </section>
    </Shell>
  );
};
