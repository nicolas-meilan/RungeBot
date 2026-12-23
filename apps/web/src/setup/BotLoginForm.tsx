import { Info, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PanelChannel } from '@runge-bot/contracts/session';
import { Field, Input } from '../ui/form';
import { TwitchLoginAction } from '../session/TwitchLoginAction';
import { TwitchLoginButtonDisabled } from '../ui/TwitchButton';
import { trackPanelEvent } from '../telemetry/telemetryClient';

/** A Twitch login as people type it, without spaces, the @ of a mention, or capitals (the server normalizes it the same way). */
const normalizeLogin = (text: string): string => text.trim().replace(/^@/, '').toLowerCase();

/**
 * Asks for the Twitch login of the account that runs the channel's bot and sends the browser to its
 * Twitch login. Typing the broadcaster's own login makes their account the bot; any other account
 * has to be the one logged in on Twitch. `separate`: only for another account, as the last of steps that already
 * said to make it a moderator: it starts empty and without the warning.
 */
export const BotLoginForm = ({ channel, returnTo, separate = false }: { channel: PanelChannel; returnTo: string; separate?: boolean }) => {
  const { t } = useTranslation();
  const [botLogin, setBotLogin] = useState(separate ? '' : channel.bot ?? '');
  const username = normalizeLogin(botLogin);
  const own = username === channel.name;

  return (
    <div className="flex flex-col gap-4">
      {!separate && (
        <p role="note" className="m-0 flex items-start gap-3 rounded-xl border border-warn/35 bg-warn-soft px-4 py-3 text-sm text-fg-soft">
          <TriangleAlert className="mt-0.5 size-5 shrink-0 text-warn" aria-hidden />
          <span>{t('botLogin.moderatorWarning')}</span>
        </p>
      )}
      {!separate && channel.bot && channel.broadcasterConnected && !channel.ready && (
        <p className="m-0 text-sm text-fg-muted">{t('botLogin.relogin', { bot: channel.bot })}</p>
      )}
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
          maxLength={26}
          autoComplete="off"
          spellCheck={false}
          placeholder={separate ? `${channel.name}_bot` : channel.name}
          aria-describedby={username ? 'bot-login-hint bot-login-note' : 'bot-login-hint'}
        />
      </Field>
      {username && (
        <p id="bot-login-note" className="m-0 flex items-start gap-2 rounded-lg border border-line bg-bg/60 px-3.5 py-2.5 text-sm text-fg-soft">
          <Info className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
          <span>{own ? t('botLogin.ownNote') : t('botLogin.otherNote', { bot: username, channel: channel.name })}</span>
        </p>
      )}
      <div>
        {username ? (
          <TwitchLoginAction
            target={{ kind: 'account', role: 'bot', username, channel: channel.name, returnTo }}
            onStart={separate ? () => trackPanelEvent('bot_separate_login_started', { had_bot: channel.bot !== null }) : undefined}
          >
            {t('botLogin.button')}
          </TwitchLoginAction>
        ) : (
          <TwitchLoginButtonDisabled>{t('botLogin.button')}</TwitchLoginButtonDisabled>
        )}
      </div>
    </div>
  );
};
