import { Link, useNavigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { PanelChannel, Session } from '@twitch-bot/contracts/session';
import { usePanelEvents, type Connection } from '../events/panelEvents';
import { useLogout } from '../session/session';
import { ownChannel } from '../setup/setup';
import ui from '../ui/ui.module.css';
import { sectionsFor } from './sections';
import styles from './Shell.module.css';

const CONNECTION_LABELS: Record<Connection, string> = {
  connecting: 'Connecting to live updates…',
  open: 'Live updates on',
  closed: 'Live updates off: reconnecting',
};

/** The menu of the panel: channel picker, the sections the person can use there, and the account. */
export const Shell = ({ session, channel, children }: { session: Session; channel?: PanelChannel; children: ReactNode }) => {
  const navigate = useNavigate();
  const logout = useLogout();
  const { connection } = usePanelEvents();

  return (
    <div className={styles.shell}>
      <nav className={styles.nav} aria-label="Panel">
        <div className={styles.brand}>
          <span className={ui.logo} aria-hidden="true">B</span>
          Twitch Bot
        </div>
        {session.channels.length > 0 && (
          <div className={styles.picker}>
            <label className={ui.label} htmlFor="channel-picker">Channel</label>
            <select
              id="channel-picker"
              className={styles.select}
              value={channel?.id ?? ''}
              onChange={(event) => void navigate({ to: '/channels/$channelId', params: { channelId: event.target.value } })}
            >
              {!channel && <option value="" disabled>Pick a channel</option>}
              {session.channels.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}{option.access === 'moderator' ? ' (moderator)' : ''}
                </option>
              ))}
            </select>
          </div>
        )}
        {!ownChannel(session) && (
          <Link
            to="/setup"
            className={styles.section}
            activeProps={{ className: `${styles.section} ${styles.active}`, 'aria-current': 'page' }}
          >
            Add your channel
          </Link>
        )}
        {channel && (
          <ul className={styles.sections}>
            {sectionsFor(channel.access).map((section) => (
              <li key={section.label}>
                {section.path === undefined ? (
                  <span className={`${styles.section} ${styles.soon}`} aria-disabled="true">
                    {section.label} <span className={styles.soonTag}>Soon</span>
                  </span>
                ) : (
                  <Link
                    to={`/channels/$channelId${section.path}`}
                    params={{ channelId: String(channel.id) }}
                    className={styles.section}
                    activeProps={{ className: `${styles.section} ${styles.active}`, 'aria-current': 'page' }}
                    activeOptions={{ exact: section.path === '' }}
                  >
                    {section.label}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        )}
        <div className={styles.footer}>
          <span className={connection === 'open' ? ui.pillOk : ui.pill} role="status">{CONNECTION_LABELS[connection]}</span>
          <div className={styles.user}>
            <span>{session.user.username}</span>
            <span className={ui.muted}>Twitch: {session.user.login}</span>
          </div>
          <button type="button" className={ui.button} onClick={() => logout.mutate()} disabled={logout.isPending}>
            Log out
          </button>
        </div>
      </nav>
      <main className={styles.content}>
        {children}
      </main>
    </div>
  );
};
