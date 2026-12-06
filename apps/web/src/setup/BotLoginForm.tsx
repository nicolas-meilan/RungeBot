import { useState } from 'react';
import type { PanelChannel } from '@twitch-bot/contracts/session';
import ui from '../ui/ui.module.css';
import { getAccountLoginUrl } from './setup';
import styles from './Setup.module.css';

type BotChoice = 'own' | 'other';

/**
 * Chooses the account that runs the channel's bot and sends the browser to its Twitch login. The bot
 * may be the broadcaster's own account; another account has to be the one logged in on Twitch.
 */
export const BotLoginForm = ({ channel, returnTo }: { channel: PanelChannel; returnTo: string }) => {
  const otherBot = channel.bot && channel.bot !== channel.name ? channel.bot : '';
  const [choice, setChoice] = useState<BotChoice>(otherBot ? 'other' : 'own');
  const [botLogin, setBotLogin] = useState(otherBot);
  const username = choice === 'own' ? channel.name : botLogin.trim();

  return (
    <div className={styles.steps}>
      {channel.bot && (
        <p className={ui.muted}>
          The bot of this channel is {channel.bot}, but it has to log in again before it can run the channel.
        </p>
      )}
      <fieldset className={styles.choices}>
        <legend className={ui.label}>Which account is the bot?</legend>
        <label className={styles.choice}>
          <input type="radio" name="bot-account" checked={choice === 'own'} onChange={() => setChoice('own')} />
          <span>My own account ({channel.name})</span>
        </label>
        <label className={styles.choice}>
          <input type="radio" name="bot-account" checked={choice === 'other'} onChange={() => setChoice('other')} />
          <span>Another Twitch account</span>
        </label>
      </fieldset>
      {choice === 'other' && (
        <div className={ui.field}>
          <label className={ui.label} htmlFor="bot-login">Bot&apos;s Twitch login</label>
          <input
            id="bot-login"
            className={ui.input}
            value={botLogin}
            onChange={(event) => setBotLogin(event.target.value)}
            maxLength={25}
            autoComplete="off"
            aria-describedby="bot-login-hint"
          />
          <span id="bot-login-hint" className={ui.hint}>
            Twitch will ask you to log in as that account: if you are logged in as {channel.name}, switch accounts there.
          </span>
        </div>
      )}
      {username ? (
        <a className={ui.primary} href={getAccountLoginUrl({ role: 'bot', username, channel: channel.name, returnTo })}>
          Log in the bot with Twitch
        </a>
      ) : (
        <button type="button" className={ui.primary} disabled>Log in the bot with Twitch</button>
      )}
    </div>
  );
};
