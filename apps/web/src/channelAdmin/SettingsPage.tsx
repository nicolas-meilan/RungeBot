import { Shield, Sparkles, SquareTerminal } from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { settingsSchema, type ChannelSettingKey, type ChannelSettings, type Settings } from '@runge-bot/contracts/channels';
import { useCurrentChannel } from '../channel/currentChannel';
import { FirstCreateCoach, useFirstCreateGuide } from '../content/FirstCreateGuide';
import { channelPath, useChannelQuery, useChannelWrite } from '../content/resources';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { Field, FormActions, Input } from '../ui/form';
import { PageHeader } from '../ui/layout';
import { ErrorMessage, Success } from '../ui/messages';
import { FormSkeleton } from '../ui/Skeleton';
import { Switch } from '../ui/Switch';
import { GuideLink } from '../docs/GuideLink';
import { RecipeLink } from '../docs/GuideLink';
import { DesktopSettings } from '../desktop/DesktopSettings';
import { PrivacySettings } from '../telemetry/StatsSettings';
import { LanguageSelect } from '../i18n/LanguageSelect';
import { currentLanguage, type Language } from '../i18n';
import { useLocation } from '@tanstack/react-router';

type BooleanSetting = { [Key in ChannelSettingKey]: ChannelSettings[Key] extends boolean ? Key : never }[ChannelSettingKey];
type ValueSetting = Exclude<ChannelSettingKey, BooleanSetting>;

// The top margin leaves the box below the edge when the AI guide scrolls to it.
const settingBoxClass = 'scroll-mt-8 flex flex-col gap-3 rounded-xl border border-line bg-bg/40 p-4';

/** The hint of the AI server's URL: the base URLs of well-known providers, and of a server on the same computer. */
const AiUrlHint = () => {
  const { t } = useTranslation();
  const examples = [
    ['Groq', 'https://api.groq.com/openai/v1'],
    ['OpenAI', 'https://api.openai.com/v1'],
    ['OpenRouter', 'https://openrouter.ai/api/v1'],
    [t('settings.aiUrl.local'), 'http://localhost:1234/v1'],
  ];
  return (
    <>
      {t('settings.aiUrl.hint')}
      {examples.map(([name, url]) => (
        <span key={url} className="block">• {name}: <span className="font-mono break-all">{url}</span></span>
      ))}
    </>
  );
};

/** A setting that is on or off: it saves as soon as it changes. */
const SwitchSetting = ({ settingKey, settings }: { settingKey: BooleanSetting; settings: Settings }) => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const id = useId();
  const save = useChannelWrite(channel.id, 'settings');
  return (
    <div className={settingBoxClass} data-first-create={`ai-${settingKey}`}>
      <Switch
        id={`${id}-switch`}
        label={t(`settings.${settingKey}.label`)}
        hint={t(`settings.${settingKey}.hint`)}
        checked={settings.settings[settingKey]}
        disabled={save.isPending}
        onCheckedChange={(checked) => save.mutate({
          path: channelPath(channel.id, 'settings', settingKey), method: 'PUT', body: { value: checked },
        })}
      />
      <ErrorMessage error={save.error} />
    </div>
  );
};

/** A setting with a value: it saves with its button, and goes back to its default while it is changed. */
const ValueSettingForm = ({ settingKey, placeholder, numeric = false, settings }: {
  settingKey: ValueSetting;
  placeholder?: string;
  numeric?: boolean;
  settings: Settings;
}) => {
  const { t } = useTranslation();
  const label = t(`settings.${settingKey}.label`);
  const hint = settingKey === 'aiUrl' ? <AiUrlHint /> : t(`settings.${settingKey}.hint`);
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
      onSuccess: () => { setDraft(undefined); setSaved(t('settings.saved', { label })); },
    });
  };
  const restore = () => {
    save.reset();
    reset.mutate({ path: channelPath(channel.id, 'settings', settingKey), method: 'DELETE' }, {
      onSuccess: () => { setDraft(undefined); setSaved(t('settings.reset', { label })); },
    });
  };
  const error = save.error ?? reset.error;
  return (
    <form className={settingBoxClass} onSubmit={submit} aria-label={t('settings.formLabel', { label })} data-first-create={`ai-${settingKey}`}>
      <Field label={label} htmlFor={`${id}-value`} hint={hint} hintId={`${id}-hint`}>
        <Input
          id={`${id}-value`}
          className={numeric ? 'sm:max-w-40' : undefined}
          inputMode={numeric ? 'numeric' : undefined}
          placeholder={placeholder}
          value={value}
          aria-describedby={`${id}-hint`}
          aria-invalid={error ? true : undefined}
          onChange={(event) => { setDraft(event.target.value); setSaved(undefined); }}
        />
      </Field>
      <ErrorMessage error={error} />
      <FormActions className="pt-0">
        <Button type="submit" variant="primary" size="sm" disabled={save.isPending || value === current}>{t('common.save')}</Button>
        {isStored && (
          <Button variant="ghost" size="sm" disabled={reset.isPending} onClick={restore}>{t('settings.resetButton')}</Button>
        )}
        {saved && !error && <Success>{saved}</Success>}
      </FormActions>
    </form>
  );
};

/** The AI server's API key: it can be replaced or removed, never read back (the field only says whether one is saved). */
const AiApiKeyForm = ({ settings }: { settings: Settings }) => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const id = useId();
  const save = useChannelWrite(channel.id, 'settings');
  const remove = useChannelWrite(channel.id, 'settings');
  const [value, setValue] = useState('');
  const [saved, setSaved] = useState<string>();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    remove.reset();
    save.mutate({ path: channelPath(channel.id, 'settings', 'ai-api-key'), method: 'PUT', body: { value: value.trim() } }, {
      onSuccess: () => { setValue(''); setSaved(t('settings.aiApiKey.saved')); },
    });
  };
  const removeKey = () => {
    save.reset();
    remove.mutate({ path: channelPath(channel.id, 'settings', 'ai-api-key'), method: 'DELETE' }, {
      onSuccess: () => { setValue(''); setSaved(t('settings.aiApiKey.removed')); },
    });
  };
  const error = save.error ?? remove.error;
  return (
    <form className={settingBoxClass} onSubmit={submit} aria-label={t('settings.formLabel', { label: t('settings.aiApiKey.label') })} data-first-create="ai-aiApiKey">
      <Field label={t('settings.aiApiKey.label')} htmlFor={`${id}-value`} hint={t('settings.aiApiKey.hint')} hintId={`${id}-hint`}>
        <Input
          id={`${id}-value`}
          type="password"
          autoComplete="off"
          placeholder={settings.aiApiKey ? t('settings.aiApiKey.storedPlaceholder') : t('settings.aiApiKey.placeholder')}
          value={value}
          aria-describedby={`${id}-hint`}
          aria-invalid={error ? true : undefined}
          onChange={(event) => { setValue(event.target.value); setSaved(undefined); }}
        />
      </Field>
      <ErrorMessage error={error} />
      <FormActions className="pt-0">
        <Button type="submit" variant="primary" size="sm" disabled={save.isPending || !value.trim()}>{t('common.save')}</Button>
        {settings.aiApiKey && (
          <Button variant="ghost" size="sm" disabled={remove.isPending} onClick={removeKey}>{t('settings.aiApiKey.remove')}</Button>
        )}
        {saved && !error && <Success>{saved}</Success>}
      </FormActions>
    </form>
  );
};

/** Uses the panel language initially; the saved AI language can then change independently. */
const AiChatLanguageSetting = ({ settings }: { settings: Settings }) => {
  const { t, i18n } = useTranslation();
  const channel = useCurrentChannel();
  const save = useChannelWrite(channel.id, 'settings');
  const choseLanguage = useRef(false);
  const syncedLanguage = useRef(false);
  const language: Language = settings.stored.aiChatLanguage === undefined ? currentLanguage() : settings.settings.aiChatLanguage;

  useEffect(() => {
    if (choseLanguage.current || syncedLanguage.current || settings.stored.aiChatLanguage !== undefined) return;
    const panelLanguage = currentLanguage();
    if (settings.settings.aiChatLanguage === panelLanguage) return;
    syncedLanguage.current = true;
    save.mutate({ path: channelPath(channel.id, 'settings', 'aiChatLanguage'), method: 'PUT', body: { value: panelLanguage } });
  }, [channel.id, i18n.resolvedLanguage, save, settings.settings.aiChatLanguage, settings.stored.aiChatLanguage]);

  return (
    <div className={settingBoxClass} data-first-create="ai-aiChatLanguage">
      <Field label={t('settings.aiChatLanguage.label')} hint={t('settings.aiChatLanguage.hint')}>
        <LanguageSelect
          ariaLabel={t('settings.aiChatLanguage.label')}
          value={language}
          onValueChange={(value) => {
            choseLanguage.current = true;
            save.mutate({ path: channelPath(channel.id, 'settings', 'aiChatLanguage'), method: 'PUT', body: { value } });
          }}
          className="w-40"
        />
      </Field>
      <ErrorMessage error={save.error} />
    </div>
  );
};

/**
 * The guide of the AI page. It opens by itself while the channel never had an AI server or key, and goes on
 * after they are saved, until the person skips or finishes it.
 */
const AiSetupGuide = ({ channelId, configured }: { channelId: string; configured: boolean }) => {
  const guide = useFirstCreateGuide(channelId, 'ai');
  const checked = useRef(false);
  useEffect(() => {
    if (checked.current) return;
    checked.current = true;
    if (!configured) guide.begin();
  }, [configured, guide]);
  return <FirstCreateCoach resource="ai" active={guide.active} onClose={guide.dismiss} onFinish={guide.complete} />;
};

/** The channel's options: the command prefix, who can use what, and the AI. Only the broadcaster opens it. */
export const SettingsPage = () => {
  const { t } = useTranslation();
  const isAiPage = useLocation({ select: (location) => location.pathname.endsWith('/ai') });
  const channel = useCurrentChannel();
  const settings = useChannelQuery(channel.id, 'settings', channelPath(channel.id, 'settings'), settingsSchema);
  const data = settings.data;
  return (
    <>
      <PageHeader title={isAiPage ? t('settings.aiTitle') : t('settings.title')} description={isAiPage ? t('settings.aiDescription') : t('settings.description')} actions={isAiPage ? <><GuideLink page="ai" /><RecipeLink group="basics" recipeId="groq-chat-ai" label={t('settings.aiRecipeLink')} /></> : <GuideLink page="channel" section="settings" />} />
      {settings.isPending && <FormSkeleton fields={5} />}
      <ErrorMessage error={settings.error} />
      {data && (
        <div className="grid items-stretch gap-5 xl:grid-cols-2">
          {!isAiPage && <DesktopSettings />}
          {!isAiPage && <>
          <Card aria-labelledby="commands-title">
            <CardHeader id="commands-title" title={t('settings.commandsTitle')} icon={<SquareTerminal aria-hidden />} />
            <ValueSettingForm
              settingKey="commandPrefix"
              placeholder="!"
              settings={data}
            />
          </Card>
          <Card aria-labelledby="moderators-title">
            <CardHeader id="moderators-title" title={t('settings.moderatorsTitle')} icon={<Shield aria-hidden />} />
            <SwitchSetting
              settingKey="allowModPanel"
              settings={data}
            />
            <SwitchSetting
              settingKey="allowModAdminCommands"
              settings={data}
            />
          </Card>
          </>}
          {isAiPage && <Card aria-labelledby="ai-title" className="xl:col-span-2">
            <CardHeader
              id="ai-title"
              title={t('settings.aiTitle')}
              icon={<Sparkles aria-hidden />}
              description={t('settings.aiDescription')}
            />
            <SwitchSetting settingKey="aiHelperEnabled" settings={data} />
            <SwitchSetting settingKey="aiChatEnabled" settings={data} />
            <div className="grid gap-3 lg:grid-cols-2">
              <ValueSettingForm
                settingKey="aiUrl"
                placeholder={t('settings.aiUrl.placeholder')}
                settings={data}
              />
              <ValueSettingForm
                settingKey="aiModel"
                placeholder={t('settings.aiModel.placeholder')}
                settings={data}
              />
              <AiApiKeyForm settings={data} />
              <ValueSettingForm
                settingKey="aiMemoryMessages"
                numeric
                settings={data}
              />
              <ValueSettingForm settingKey="aiCooldownSeconds" numeric settings={data} />
              <AiChatLanguageSetting settings={data} />
              <ValueSettingForm
                settingKey="aiTrigger"
                placeholder={channel.bot ? `@${channel.bot}` : t('settings.aiTrigger.placeholder')}
                settings={data}
              />
            </div>
          </Card>}
          {!isAiPage && <PrivacySettings />}
        </div>
      )}
      {data && isAiPage && <AiSetupGuide key={channel.id} channelId={channel.id} configured={data.settings.aiUrl !== '' || data.aiApiKey} />}
    </>
  );
};

/** The AI controls have their own top-level channel menu page. */
export const AiSettingsPage = () => <SettingsPage />;
