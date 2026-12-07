import { Bot, UserRound } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PanelChannel } from '@runge-bot/contracts/session';
import { cn } from '../ui/cn';
import { Field, Input } from '../ui/form';
import { TwitchLoginButtonDisabled, TwitchLoginLink } from '../ui/TwitchButton';
import { getAccountLoginUrl } from './setup';

type BotChoice = 'own' | 'other';

const choiceClass = cn(
  'flex cursor-pointer items-center gap-3 rounded-xl border border-line-strong bg-bg p-3.5 transition-colors hover:border-fg-muted/50',
  'has-[input:checked]:border-accent has-[input:checked]:bg-accent-soft has-[input:focus-visible]:ring-4 has-[input:focus-visible]:ring-accent/20',
);

/**
 * Chooses the account that runs the channel's bot and sends the browser to its Twitch login. The bot
 * may be the broadcaster's own account; another account has to be the one logged in on Twitch.
 */
export const BotLoginForm = ({ channel, returnTo }: { channel: PanelChannel; returnTo: string }) => {
  const { t } = useTranslation();
  const otherBot = channel.bot && channel.bot !== channel.name ? channel.bot : '';
  const [choice, setChoice] = useState<BotChoice>(otherBot ? 'other' : 'own');
  const [botLogin, setBotLogin] = useState(otherBot);
  const username = choice === 'own' ? channel.name : botLogin.trim();

  return (
    <div className="flex flex-col gap-4">
      {channel.bot && (
        <p className="m-0 text-sm text-fg-muted">{t('botLogin.relogin', { bot: channel.bot })}</p>
      )}
      <fieldset className="m-0 flex flex-col gap-2.5 border-0 p-0">
        <legend className="mb-2 p-0 text-[13px] font-medium text-fg-soft">{t('botLogin.which')}</legend>
        <div className="grid gap-2.5 sm:grid-cols-2">
          <label className={choiceClass}>
            <input className="sr-only" type="radio" name="bot-account" checked={choice === 'own'} onChange={() => setChoice('own')} />
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-active text-accent" aria-hidden><UserRound className="size-[18px]" /></span>
            <span className="text-sm text-fg">{t('botLogin.own', { channel: channel.name })}</span>
          </label>
          <label className={choiceClass}>
            <input className="sr-only" type="radio" name="bot-account" checked={choice === 'other'} onChange={() => setChoice('other')} />
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-active text-accent" aria-hidden><Bot className="size-[18px]" /></span>
            <span className="text-sm text-fg">{t('botLogin.other')}</span>
          </label>
        </div>
      </fieldset>
      {choice === 'other' && (
        <Field
          label={t('botLogin.loginLabel')}
          htmlFor="bot-login"
          hintId="bot-login-hint"
          hint={t('botLogin.loginHint', { channel: channel.name })}
        >
          <Input
            id="bot-login"
            value={botLogin}
            onChange={(event) => setBotLogin(event.target.value)}
            maxLength={25}
            autoComplete="off"
            aria-describedby="bot-login-hint"
          />
        </Field>
      )}
      <div>
        {username ? (
          <TwitchLoginLink href={getAccountLoginUrl({ role: 'bot', username, channel: channel.name, returnTo })}>
            {t('botLogin.button')}
          </TwitchLoginLink>
        ) : (
          <TwitchLoginButtonDisabled>{t('botLogin.button')}</TwitchLoginButtonDisabled>
        )}
      </div>
    </div>
  );
};
