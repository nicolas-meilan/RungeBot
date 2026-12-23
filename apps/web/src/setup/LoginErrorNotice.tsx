import { translateServerError } from '../api/serverErrors';
import { Alert } from '../ui/messages';
import { useLoginError } from './setup';

/** Why the last Twitch login failed, in the person's language when it is a known reason. */
export const LoginErrorNotice = () => {
  const error = useLoginError();
  return error ? <Alert>{translateServerError(error)}</Alert> : null;
};
