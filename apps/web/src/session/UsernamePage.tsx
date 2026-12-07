import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { AuthCard, AuthLayout } from '../ui/AuthLayout';
import { Button } from '../ui/Button';
import { Field, Input } from '../ui/form';
import { LOGO_URL } from '../ui/logo';
import { ErrorMessage } from '../ui/messages';
import { useLogout, useSetUsername } from './session';

/** New accounts get a generic name: they choose theirs before anything else. */
export const UsernamePage = () => {
  const { t } = useTranslation();
  const [username, setUsername] = useState('');
  const save = useSetUsername();
  const logout = useLogout();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(username.trim());
  };

  return (
    <AuthLayout>
      <AuthCard>
        <form className="flex flex-col gap-6" onSubmit={submit} aria-labelledby="username-title">
          <div className="flex flex-col items-center gap-4 text-center">
            <img className="size-24 object-contain drop-shadow-[0_10px_30px_rgba(145,70,255,0.45)]" src={LOGO_URL} alt="" />
            <div>
              <h1 id="username-title" className="m-0 text-2xl font-bold tracking-tight">{t('username.title')}</h1>
              <p className="mt-2 mb-0 text-sm text-fg-muted">{t('username.subtitle')}</p>
            </div>
          </div>
          <Field label={t('username.label')} htmlFor="username" hint={t('username.hint')} hintId="username-hint">
            <Input
              id="username"
              className="h-11"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
              maxLength={25}
              required
              aria-describedby="username-hint"
              aria-invalid={save.isError}
            />
          </Field>
          <ErrorMessage error={save.error} />
          <div className="flex flex-col gap-2.5">
            <Button type="submit" variant="primary" size="lg" disabled={save.isPending}>{t('username.continue')}</Button>
            <Button variant="ghost" onClick={() => logout.mutate()} disabled={logout.isPending}>{t('shell.logOut')}</Button>
          </div>
        </form>
      </AuthCard>
    </AuthLayout>
  );
};
