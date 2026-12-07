import { useId, useState, type FormEvent } from 'react';
import { settingsSchema, type ChannelSettingKey, type ChannelSettings, type Settings } from '@twitch-bot/contracts/channels';
import { useCurrentChannel } from '../channel/currentChannel';
import styles from '../content/content.module.css';
import { channelPath, useChannelQuery, useChannelWrite } from '../content/resources';
import { ErrorMessage, Loading } from '../ui/messages';
import ui from '../ui/ui.module.css';

type BooleanSetting = { [Key in ChannelSettingKey]: ChannelSettings[Key] extends boolean ? Key : never }[ChannelSettingKey];
type ValueSetting = Exclude<ChannelSettingKey, BooleanSetting>;

/** A setting that is on or off: it saves as soon as it changes. */
const SwitchSetting = ({ settingKey, label, hint, settings }: {
  settingKey: BooleanSetting;
  label: string;
  hint: string;
  settings: Settings;
}) => {
  const channel = useCurrentChannel();
  const id = useId();
  const save = useChannelWrite(channel.id, 'settings');
  return (
    <div className={ui.field}>
      <label className={ui.checkbox}>
        <input
          type="checkbox"
          checked={settings.settings[settingKey]}
          disabled={save.isPending}
          aria-describedby={`${id}-hint`}
          onChange={(event) => save.mutate({
            path: channelPath(channel.id, 'settings', settingKey), method: 'PUT', body: { value: event.target.checked },
          })}
        />
        {label}
      </label>
      <span id={`${id}-hint`} className={ui.hint}>{hint}</span>
      <ErrorMessage error={save.error} />
    </div>
  );
};

/** A setting with a value: it saves with its button, and goes back to its default while it is changed. */
const ValueSettingForm = ({ settingKey, label, hint, placeholder, numeric = false, settings }: {
  settingKey: ValueSetting;
  label: string;
  hint: string;
  placeholder?: string;
  numeric?: boolean;
  settings: Settings;
}) => {
  const channel = useCurrentChannel();
  const id = useId();
  const save = useChannelWrite(channel.id, 'settings');
  const reset = useChannelWrite(channel.id, 'settings');
  const current = String(settings.settings[settingKey]);
  // What is typed, until it is saved: before that, and after it, the field shows the stored value.
  const [draft, setDraft] = useState<string>();
  const value = draft ?? current;
  const [saved, setSaved] = useState<string>();
  const isStored = settings.stored[settingKey] !== undefined;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = value.trim();
    // A number goes as one; anything else goes as typed, so the server explains what is wrong.
    const body = { value: numeric && /^\d+$/.test(text) ? Number(text) : text };
    reset.reset();
    save.mutate({ path: channelPath(channel.id, 'settings', settingKey), method: 'PUT', body }, {
      onSuccess: () => { setDraft(undefined); setSaved(`${label} saved.`); },
    });
  };
  const restore = () => {
    save.reset();
    reset.mutate({ path: channelPath(channel.id, 'settings', settingKey), method: 'DELETE' }, {
      onSuccess: () => { setDraft(undefined); setSaved(`${label} is back to its default.`); },
    });
  };
  const error = save.error ?? reset.error;
  return (
    <form className={styles.form} onSubmit={submit} aria-label={`${label} setting`}>
      <div className={ui.field}>
        <label className={ui.label} htmlFor={`${id}-value`}>{label}</label>
        <input
          id={`${id}-value`}
          className={ui.input}
          inputMode={numeric ? 'numeric' : undefined}
          placeholder={placeholder}
          value={value}
          aria-describedby={`${id}-hint`}
          aria-invalid={error ? true : undefined}
          onChange={(event) => { setDraft(event.target.value); setSaved(undefined); }}
        />
        <span id={`${id}-hint`} className={ui.hint}>{hint}</span>
      </div>
      <ErrorMessage error={error} />
      {saved && !error && <p role="status" className={ui.success}>{saved}</p>}
      <div className={styles.actions}>
        <button type="submit" className={ui.primary} disabled={save.isPending || value === current}>Save</button>
        {isStored && (
          <button type="button" className={ui.button} disabled={reset.isPending} onClick={restore}>Reset to default</button>
        )}
      </div>
    </form>
  );
};

/** The channel's options: the command prefix, who can use what, and the AI. Only the broadcaster opens it. */
export const SettingsPage = () => {
  const channel = useCurrentChannel();
  const settings = useChannelQuery(channel.id, 'settings', channelPath(channel.id, 'settings'), settingsSchema);
  const data = settings.data;
  return (
    <>
      <header className={styles.header}><h1 className={styles.title}>Settings</h1></header>
      {settings.isPending && <Loading />}
      <ErrorMessage error={settings.error} />
      {data && (
        <div className={styles.stack}>
          <section className={`${ui.card} ${styles.stack}`} aria-labelledby="commands-title">
            <h2 id="commands-title" className={ui.cardTitle}>Commands</h2>
            <ValueSettingForm
              settingKey="commandPrefix"
              label="Command prefix"
              hint="The symbol that starts the chat commands, such as ! in !commands. One of: ! # $ % & * + - : ; = ? ^ ~ |"
              placeholder="!"
              settings={data}
            />
          </section>
          <section className={`${ui.card} ${styles.stack}`} aria-labelledby="moderators-title">
            <h2 id="moderators-title" className={ui.cardTitle}>Moderators</h2>
            <SwitchSetting
              settingKey="allowModPanel"
              label="Moderators can use this panel"
              hint="Your Twitch moderators manage commands, events, timers, and lists, and send chat messages. Settings, variables, the overlay, and export and import stay yours."
              settings={data}
            />
            <SwitchSetting
              settingKey="allowModAdminCommands"
              label="Moderators can use the admin chat commands"
              hint="Adding and changing commands, timers, and lists from the chat. Only you can change this option."
              settings={data}
            />
          </section>
          <section className={`${ui.card} ${styles.stack}`} aria-labelledby="ai-title">
            <h2 id="ai-title" className={ui.cardTitle}>AI</h2>
            <p className={ui.muted}>Chat messages with the trigger go to an OpenAI-compatible server, which answers in the chat.</p>
            <ValueSettingForm
              settingKey="aiUrl"
              label="Server URL"
              hint="Base URL of the server, for example http://localhost:1234. Empty: the AI is off."
              placeholder="Off"
              settings={data}
            />
            <ValueSettingForm
              settingKey="aiModel"
              label="Model"
              hint="The model's name on the server. Empty: the first model the server lists."
              placeholder="The server's first model"
              settings={data}
            />
            <ValueSettingForm
              settingKey="aiMemoryMessages"
              label="Messages it remembers"
              hint="How many messages of the conversation the AI keeps, from 1 to 50."
              numeric
              settings={data}
            />
            <ValueSettingForm
              settingKey="aiTrigger"
              label="Trigger"
              hint="Text that sends a chat message to the AI. Empty: @ and the bot's username."
              placeholder={channel.bot ? `@${channel.bot}` : '@ and the bot\'s username'}
              settings={data}
            />
          </section>
        </div>
      )}
    </>
  );
};
