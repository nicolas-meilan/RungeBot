import { isApiError } from '../api/apiClient';
import styles from './ui.module.css';

/** The message of a failed request: the server's (the same the chat shows) or a generic one. */
export const errorMessage = (error: unknown): string => (
  isApiError(error) ? error.message : 'Could not reach the server. Check that the bot is running.'
);

export const ErrorMessage = ({ error }: { error: unknown }) => (
  error ? <p role="alert" className={styles.error}>{errorMessage(error)}</p> : null
);

export const Loading = ({ label = 'Loading…' }: { label?: string }) => (
  <p role="status" className={styles.muted}>{label}</p>
);
