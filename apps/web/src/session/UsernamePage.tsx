import { useState, type FormEvent } from 'react';
import { ErrorMessage } from '../ui/messages';
import styles from '../ui/ui.module.css';
import { useLogout, useSetUsername } from './session';

/** New accounts get a generic name: they choose theirs before anything else. */
export const UsernamePage = () => {
  const [username, setUsername] = useState('');
  const save = useSetUsername();
  const logout = useLogout();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(username.trim());
  };

  return (
    <main className={styles.centered}>
      <form className={`${styles.card} ${styles.narrow}`} onSubmit={submit} aria-labelledby="username-title">
        <h1 id="username-title" className={styles.cardTitle}>Choose your username</h1>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="username">Username</label>
          <input
            id="username"
            className={styles.input}
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            autoComplete="username"
            maxLength={25}
            required
            aria-describedby="username-hint"
            aria-invalid={save.isError}
          />
          <span id="username-hint" className={styles.hint}>
            Your name in the bot: 3 to 25 letters, numbers, or underscores.
          </span>
        </div>
        <ErrorMessage error={save.error} />
        <button type="submit" className={styles.primary} disabled={save.isPending}>Continue</button>
        <button type="button" className={styles.button} onClick={() => logout.mutate()} disabled={logout.isPending}>
          Log out
        </button>
      </form>
    </main>
  );
};
