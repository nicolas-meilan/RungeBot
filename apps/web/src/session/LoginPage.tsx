import styles from '../ui/ui.module.css';
import { LOGO_URL } from '../ui/logo';
import { getLoginUrl } from './session';

/** The only way in: Twitch's login, coming back to the page the person was on. */
export const LoginPage = () => (
  <main className={styles.centered}>
    <section className={`${styles.card} ${styles.narrow}`} aria-labelledby="login-title">
      <img className={styles.logo} src={LOGO_URL} alt="" />
      <div>
        <h1 id="login-title" className={styles.cardTitle}>RungeBot</h1>
        <p className={styles.muted}>Manage your channel&apos;s bot: commands, events, timers, and more.</p>
      </div>
      <a className={styles.primary} href={getLoginUrl(`${window.location.pathname}${window.location.search}`)}>
        Log in with Twitch
      </a>
    </section>
  </main>
);
