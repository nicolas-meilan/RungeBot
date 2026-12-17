import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useRouterState } from '@tanstack/react-router';
import { Globe, Plus, SlidersHorizontal, SquareTerminal, X } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { commandSchema, type Command, type CreateCommand } from '@runge-bot/contracts/channels';
import { currentLanguage } from '../../i18n';
import { getDesktopBridge } from '../../desktop/desktopBridge';
import { apiRequest } from '../../api/apiClient';
import { channelResourceKey } from '../../api/keys';
import { useCurrentChannel } from '../../channel/currentChannel';
import { Button } from '../../ui/Button';
import { allowNextUnsavedNavigation, UnsavedChangesGuard } from '../../ui/UnsavedChangesGuard';
import { Card, CardHeader } from '../../ui/Card';
import { Checkbox, Field, FormActions, FormRow, Hint, Input } from '../../ui/form';
import { BackIcon, backLinkClass, PageHeader, Stack } from '../../ui/layout';
import { Alert, ErrorMessage, explainError, Success } from '../../ui/messages';
import { FormSkeleton } from '../../ui/Skeleton';
import { Select } from '../../ui/Select';
import { useToast } from '../../ui/Toast';
import { EditorGuide } from '../../docs/EditorGuide';
import { GuideLink } from '../../docs/GuideLink';
import type { TemplateContext } from '../../docs/model';
import { TemplateHelp, useTemplateField } from '../../docs/TemplateHelp';
import { TemplateField } from '../template/TemplateField';
import { channelPath, useChannelQuery } from '../resources';
import { firstCommandInitial } from './FirstCommandCoach';
import { FirstCreateCoach, useFirstCreateGuide } from '../FirstCreateGuide';
import { CommandDefaults } from './CommandDefaults';
import {
  aliasLabel, EMPTY_COMMAND_FORM, REQUEST_METHODS, ROLE_DISPLAY_ORDER, roleLabel, toCommandBody, toCommandForm, words, type CommandForm, type Header,
} from './commandForm';
import { callsSubcommand, fitSubcommands, isSameDefinition, type TwitchPreset } from './twitchPresets';
import { TwitchPresetPicker } from './TwitchPresetPicker';

const commandListSchema = z.array(commandSchema);

/** What the form saves: the command, and the subcommands its preset brought. */
interface CommandSave {
  body: CreateCommand;
  subcommands: CreateCommand[];
}

/**
 * Saves the command (POST without `alias`, PUT with it) and reloads the channel's commands. First it
 * creates the preset's subcommands that the command still calls and the channel does not have, fitted
 * again to its commands as they are now: they may have changed since the preset filled the form.
 */
const useSaveCommand = (channelId: string, alias?: string) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ body, subcommands }: CommandSave) => {
      const commandsPath = channelPath(channelId, 'commands');
      const called = subcommands.filter(({ aliases }) => callsSubcommand(body, aliases[0]!));
      let command = body;
      if (called.length > 0) {
        const stored = await apiRequest(commandsPath, commandListSchema);
        const names = new Set(stored.flatMap(({ aliases }) => aliases));
        const fitted = fitSubcommands({ command: body, subcommands: called }, stored);
        command = fitted.command;
        for (const subcommand of fitted.subcommands.filter(({ aliases }) => !names.has(aliases[0]!))) {
          await apiRequest(commandsPath, commandSchema, { method: 'POST', body: subcommand });
        }
      }
      return apiRequest(
        alias ? channelPath(channelId, 'commands', alias) : commandsPath,
        commandSchema,
        { method: alias ? 'PUT' : 'POST', body: command },
      );
    },
    // Not awaited: a renamed command leaves its page right away, before its old address reloads.
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: channelResourceKey(channelId, 'commands') });
    },
  });
};

const HeaderRows = ({ headers, onChange }: { headers: Header[]; onChange: (headers: Header[]) => void }) => {
  const { t } = useTranslation();
  const id = useId();
  const update = (index: number, change: Partial<Header>) => onChange(headers.map((header, at) => (at === index ? { ...header, ...change } : header)));
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-x-2">
        <span className="text-[13px] font-medium text-fg-soft">{t('commandEditor.headers')}</span>
        <TemplateHelp contexts={['request']} allowSecrets />
      </div>
      {headers.length === 0 && <p className="m-0 text-xs text-fg-muted">{t('commandEditor.noHeaders')}</p>}
      {headers.map((header, index) => (
        <div key={index} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto]">
          <Input
            aria-label={t('commandEditor.headerName', { index: index + 1 })}
            placeholder={t('commandEditor.headerNamePlaceholder')}
            className="font-mono text-[13px]"
            value={header.name}
            onChange={(event) => update(index, { name: event.target.value })}
          />
          <TemplateField
            id={`${id}-${index}-value`}
            label={t('commandEditor.headerValue', { index: index + 1 })}
            contexts={['request']}
            allowSecrets
            singleLine
            placeholder={t('commandEditor.headerValuePlaceholder')}
            value={header.value}
            onChange={(value) => update(index, { value })}
          />
          <Button variant="ghost" className="text-fg-muted hover:text-error" onClick={() => onChange(headers.filter((_, at) => at !== index))}>
            <X aria-hidden />
            {t('commandEditor.removeHeader')}<span className="visually-hidden">{t('commandEditor.removeHeaderHidden', { index: index + 1 })}</span>
          </Button>
        </div>
      ))}
      <div>
        <Button size="sm" onClick={() => onChange([...headers, { name: '', value: '' }])}>
          <Plus aria-hidden />
          {t('commandEditor.addHeader')}
        </Button>
      </div>
      <span className="text-xs text-fg-muted">{t('commandEditor.headersHint')}</span>
    </div>
  );
};

/** The fields of a command. The server checks the rules and answers with the chat's message. */
const CommandFormView = ({ initial, submitLabel, onSave, onValidationError, saving, saveError, saved, firstTime = false, onVariablesOpenChange }: {
  initial: CommandForm;
  /** A new command: the help shows how to write it, not only its links. */
  firstTime?: boolean;
  onVariablesOpenChange?: (open: boolean) => void;
  submitLabel: string;
  onSave: (save: CommandSave) => void;
  onValidationError?: (message: string) => void;
  saving: boolean;
  saveError: unknown;
  saved: boolean;
}) => {
  const { t } = useTranslation();
  const id = useId();
  const channel = useCurrentChannel();
  const storedCommands = useChannelQuery(channel.id, 'commands', channelPath(channel.id, 'commands'), commandListSchema);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const draftKey = `command-draft:${pathname}`;
  const [form, setForm] = useState<CommandForm>(() => {
    if (!getDesktopBridge()) return initial;
    try {
      const draft = sessionStorage.getItem(draftKey);
      return draft ? { ...initial, ...JSON.parse(draft) as Partial<CommandForm> } : initial;
    } catch { return initial; }
  });
  const dirty = !saved && JSON.stringify(form) !== JSON.stringify(initial);
  useEffect(() => {
    if (!getDesktopBridge()) return;
    if (saved) sessionStorage.removeItem(draftKey);
    else sessionStorage.setItem(draftKey, JSON.stringify(form));
  }, [draftKey, form, saved]);
  const [localError, setLocalError] = useState<string>();
  const set = <K extends keyof CommandForm>(key: K, value: CommandForm[K]) => setForm((previous) => ({ ...previous, [key]: value }));
  const everyone = form.allowedRoles.includes('BASIC');
  const responseContexts: TemplateContext[] = form.hasRequest ? ['command', 'response'] : ['command'];
  const { field: responseField, target: responseTarget } = useTemplateField();
  const { field: urlField, target: urlTarget } = useTemplateField();
  const { field: bodyField, target: bodyTarget } = useTemplateField();
  const { field: errorField, target: errorTarget } = useTemplateField();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    try {
      const body = toCommandBody(form);
      setLocalError(undefined);
      onSave({ body, subcommands: form.preset?.subcommands ?? [] });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (onValidationError) setLocalError(undefined);
      else setLocalError(message);
      onValidationError?.(message);
    }
  };

  const applyPreset = (preset: TwitchPreset) => {
    const { command, subcommands, needsBotMod = false, needsNewLogin = false } = fitSubcommands(preset, storedCommands.data ?? []);
    setLocalError(undefined);
    setForm({ ...toCommandForm(command), preset: { definition: command.definition, subcommands, needsBotMod, needsNewLogin } });
  };
  // The command that already has one of the names the preset is about to use.
  const typedAliases = words(form.aliases.toLowerCase()).map((alias) => alias.replace(/^!/, ''));
  const nameOwner = form.preset && storedCommands.data?.find(({ aliases }) => aliases.some((alias) => typedAliases.includes(alias)));
  const takenName = nameOwner?.aliases.find((alias) => typedAliases.includes(alias));

  const guide = (
    <EditorGuide kind="command" contexts={responseContexts} target={responseTarget} compact={!firstTime} />
  );

  return (
    <div className="flex flex-col gap-5">
      <UnsavedChangesGuard dirty={dirty} onDiscard={() => sessionStorage.removeItem(draftKey)} />
      {firstTime && <TwitchPresetPicker onPick={applyPreset} />}
      {form.preset && (
        <div role="status" className="flex flex-col gap-1 rounded-xl border border-twitch/60 bg-twitch/10 px-4 py-3 text-sm text-fg-soft">
          <p className="m-0">{t('twitchPresets.filled')}</p>
          {nameOwner && takenName && (
            <p className="m-0 font-semibold text-fg">
              {t(isSameDefinition(nameOwner.definition, form.preset.definition) ? 'twitchPresets.alreadyCreated' : 'twitchPresets.nameTaken', { name: aliasLabel(takenName) })}
            </p>
          )}
          {form.preset.subcommands.length > 0 && <p className="m-0">{t('twitchPresets.createsToo', { names: form.preset.subcommands.map(({ aliases }) => aliasLabel(aliases[0]!)).join(', ') })}</p>}
          {form.preset.needsBotMod && <p className="m-0">{t('twitchPresets.needsBotMod')}</p>}
          {form.preset.needsNewLogin && <p className="m-0">{t('twitchPresets.needsNewLogin')}</p>}
        </div>
      )}
      {firstTime && guide}
      <form className="flex min-w-0 flex-col gap-5" onSubmit={submit} aria-label={t('commandEditor.formLabel')}>
        {!firstTime && guide}
      <Card>
        <CardHeader title={t('commandEditor.commandSection.title')} icon={<SquareTerminal aria-hidden />} description={t('commandEditor.commandSection.description')} />
        <Field label={t('commandEditor.aliases')} htmlFor={`${id}-aliases`} hint={t('commandEditor.aliasesHint')}>
          <Input id={`${id}-aliases`} data-first-create="commands-name" className="font-mono" spellCheck={false} value={form.aliases} onChange={(event) => set('aliases', event.target.value)} required />
        </Field>
        <fieldset className="flex min-w-0 flex-col gap-1.5" aria-describedby={`${id}-roles-hint`}>
          <legend className="mb-1.5 text-[13px] font-medium text-fg-soft">{t('commandEditor.role')}</legend>
          <div className="flex flex-wrap gap-x-5">
            {ROLE_DISPLAY_ORDER.map((role) => (role === 'BROADCASTER'
              // The broadcaster is implicit for role access; selecting it from Everyone means broadcaster only.
              ? <Checkbox
                  key={role}
                  checked={!everyone}
                  disabled={!everyone}
                  onChange={() => set('allowedRoles', [])}
                >{roleLabel(role)}</Checkbox>
              : (
                <Checkbox
                  key={role}
                  checked={form.allowedRoles.includes(role)}
                  // Everyone and individual roles are mutually exclusive.
                  onChange={(event) => {
                    if (role === 'BASIC') {
                      set('allowedRoles', event.target.checked ? ['BASIC'] : []);
                      return;
                    }
                    const nextRoles = event.target.checked
                      ? [...form.allowedRoles.filter((allowed) => allowed !== 'BASIC'), role]
                      : form.allowedRoles.filter((allowed) => allowed !== role);
                    const everyRole = ROLE_DISPLAY_ORDER.filter((candidate) => candidate !== 'BASIC' && candidate !== 'BROADCASTER');
                    set('allowedRoles', everyRole.every((candidate) => nextRoles.includes(candidate)) ? ['BASIC'] : nextRoles);
                  }}
                >
                  {roleLabel(role)}
                </Checkbox>
              )))}
          </div>
          <Hint id={`${id}-roles-hint`}>
            {everyone ? t('commandEditor.rolesEveryoneHint') : form.allowedRoles.length === 0 ? t('commandEditor.rolesNoneHint') : t('commandEditor.rolesHint')}
          </Hint>
        </fieldset>
        <Field
          label={t('commandEditor.response')}
          labelAction={<span data-first-create={firstTime ? 'commands-variables' : undefined}><TemplateHelp contexts={responseContexts} target={responseTarget} firstCreatePanelTarget={firstTime ? 'commands-variablesPanel' : undefined} onOpenChange={onVariablesOpenChange} /></span>}
          htmlFor={`${id}-response`}
          hint={t('commandEditor.responseHint')}
        >
          <TemplateField ref={responseField} id={`${id}-response`} label={t('commandEditor.response')} contexts={responseContexts} data-first-create="commands-reply" value={form.response} onChange={(value) => set('response', value)} required />
        </Field>
        <Field label={t('common.description')} htmlFor={`${id}-description`} hint={t('commandEditor.descriptionHint')}>
          <Input id={`${id}-description`} value={form.description} onChange={(event) => set('description', event.target.value)} />
        </Field>
        <Field label={t('commandEditor.cooldown')} htmlFor={`${id}-cooldown`} hint={t('commandEditor.cooldownHint')} className="sm:max-w-xs">
          <Input id={`${id}-cooldown`} type="number" min={0} max={86400} step={1} placeholder="0" value={form.cooldownSeconds} onChange={(event) => set('cooldownSeconds', event.target.value)} />
        </Field>
      </Card>

      <Card>
        <CardHeader title={t('commandEditor.argumentsSection.title')} icon={<SlidersHorizontal aria-hidden />} description={t('commandEditor.argumentsSection.description')} />
        <FormRow>
          <Field label={t('commandEditor.optional')} htmlFor={`${id}-optional`} hint={t('commandEditor.optionalHint')}>
            <Input id={`${id}-optional`} className="font-mono" spellCheck={false} value={form.optionalArguments} onChange={(event) => set('optionalArguments', event.target.value)} />
          </Field>
          <Field label={t('commandEditor.separator')} htmlFor={`${id}-separator`} hint={t('commandEditor.separatorHint')}>
            <Input
              id={`${id}-separator`}
              className="font-mono"
              value={form.argumentSeparator}
              maxLength={1}
              onChange={(event) => set('argumentSeparator', event.target.value)}
            />
          </Field>
        </FormRow>
        <Checkbox checked={form.isSubcommand} onChange={(event) => set('isSubcommand', event.target.checked)}>
          {t('commandEditor.subcommand')}
        </Checkbox>
      </Card>

      <Card>
        <CardHeader title={t('commandEditor.requestSection.title')} icon={<Globe aria-hidden />} description={t('commandEditor.requestSection.description')} />
        <Checkbox checked={form.hasRequest} onChange={(event) => set('hasRequest', event.target.checked)}>
          {t('commandEditor.hasRequest')}
        </Checkbox>
        {form.hasRequest && (
          <fieldset className="m-0 flex flex-col gap-4 rounded-xl border border-line bg-bg/40 p-4">
            <legend className="sr-only">{t('commandEditor.requestLegend')}</legend>
            <div className="grid gap-4 sm:grid-cols-[140px_minmax(0,1fr)]">
              <Field label={t('commandEditor.method')} htmlFor={`${id}-method`}>
                <Select
                  id={`${id}-method`}
                  className="font-mono"
                  value={form.method}
                  onValueChange={(method) => set('method', method)}
                  options={REQUEST_METHODS.map((method) => ({ value: method, label: method }))}
                />
              </Field>
              <Field label={t('commandEditor.url')} labelAction={<TemplateHelp contexts={['request']} target={urlTarget} />} htmlFor={`${id}-url`}>
                <TemplateField ref={urlField} id={`${id}-url`} label={t('commandEditor.url')} contexts={['request']} singleLine placeholder="https://" value={form.url} onChange={(value) => set('url', value)} required />
              </Field>
            </div>
            <HeaderRows headers={form.headers} onChange={(headers) => set('headers', headers)} />
            <Field label={t('commandEditor.body')} labelAction={<TemplateHelp contexts={['request']} target={bodyTarget} />} htmlFor={`${id}-body`} hint={t('commandEditor.bodyHint')}>
              <TemplateField ref={bodyField} id={`${id}-body`} label={t('commandEditor.body')} contexts={['request']} json className="min-h-36" placeholder={'{ "city": "{city}" }'} value={form.body} onChange={(value) => set('body', value)} />
            </Field>
            <Field label={t('commandEditor.requestError')} labelAction={<TemplateHelp contexts={['command', 'error']} target={errorTarget} />} htmlFor={`${id}-error`}>
              <TemplateField ref={errorField} id={`${id}-error`} label={t('commandEditor.requestError')} contexts={['command', 'error']} singleLine value={form.requestError} onChange={(value) => set('requestError', value)} required />
            </Field>
          </fieldset>
        )}
      </Card>

      <div className="sticky bottom-0 z-10 -mx-1 flex flex-col gap-3 rounded-2xl border border-line bg-surface/95 p-4 shadow-pop backdrop-blur">
        {localError && <Alert>{localError}</Alert>}
        <ErrorMessage error={firstTime ? undefined : saveError} />
        <FormActions className="pt-0">
          <Button type="submit" variant="primary" disabled={saving} data-first-create="commands-save">{submitLabel}</Button>
          {saved && <Success>{t('common.saved')}</Success>}
        </FormActions>
      </div>
      </form>
    </div>
  );
};

const BackToCommands = ({ channelId }: { channelId: string }) => {
  const { t } = useTranslation();
  return (
    <Link className={backLinkClass} to="/channels/$channelId/commands" params={{ channelId: String(channelId) }}>
      <BackIcon aria-hidden />
      {t('commandEditor.back')}
    </Link>
  );
};

export const NewCommandPage = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const tour = useFirstCreateGuide(String(channel.id), 'commands');
  const [variablesOpen, setVariablesOpen] = useState(false);
  const navigate = useNavigate();
  const { showToast } = useToast();
  const save = useSaveCommand(channel.id);
  const showCommandError = (error: unknown) => showToast({
    tone: 'error',
    title: t('toast.commandError.title', { reason: explainError(error) }),
  });
  return (
    <>
      <PageHeader back={<BackToCommands channelId={channel.id} />} title={t('commandEditor.newTitle')} description={t('commandEditor.newDescription')} actions={<GuideLink page="commands" />} />
      <FirstCreateCoach resource="commands" active={tour.active} onClose={tour.dismiss} showVariablesPanel={variablesOpen} />
      <CommandFormView
        initial={tour.active ? { ...EMPTY_COMMAND_FORM, ...firstCommandInitial(currentLanguage()) } : EMPTY_COMMAND_FORM}
        firstTime
        onVariablesOpenChange={setVariablesOpen}
        submitLabel={t('commandEditor.create')}
        saving={save.isPending}
        saveError={save.error}
        saved={save.isSuccess}
        onValidationError={showCommandError}
        onSave={(body) => save.mutate(body, {
          onSuccess: (command) => {
            allowNextUnsavedNavigation();
            sessionStorage.removeItem(`command-draft:${window.location.pathname}`);
            tour.complete();
            const alias = command.aliases[0];
            const displayName = aliasLabel(alias);
            showToast({
              tone: 'success',
              title: t('toast.commandAdded.title', { name: displayName }),
              description: t('toast.commandAdded.description'),
              target: { to: '/channels/$channelId/commands/$alias', params: { channelId: String(channel.id), alias } },
              action: {
                label: t('toast.commandAdded.defaultsAction'),
                target: { to: '/channels/$channelId/commands/$alias', params: { channelId: String(channel.id), alias }, hash: 'defaultvalues' },
              },
            });
            void navigate({
              to: '/channels/$channelId/commands',
              params: { channelId: String(channel.id) },
              search: { search: displayName },
            });
          },
          onError: showCommandError,
        })}
      />
    </>
  );
};

const EditCommand = ({ channelId, command }: { channelId: string; command: Command }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const hash = useRouterState({ select: (state) => state.location.hash });
  const [alias] = command.aliases;
  const save = useSaveCommand(channelId, alias);

  useEffect(() => {
    const id = decodeURIComponent(hash.replace(/^#/, ''));
    if (id) document.getElementById(id)?.scrollIntoView?.({ behavior: 'smooth' });
  }, [hash]);
  return (
    <Stack>
      <CommandFormView
        initial={toCommandForm(command)}
        submitLabel={t('common.save')}
        saving={save.isPending}
        saveError={save.error}
        saved={save.isSuccess}
        onSave={(body) => save.mutate(body, {
          // The address follows the command when its first alias changed.
          onSuccess: (saved) => {
            if (saved.aliases[0] !== alias) {
              allowNextUnsavedNavigation();
              void navigate({ to: '/channels/$channelId/commands/$alias', params: { channelId: String(channelId), alias: saved.aliases[0] }, replace: true });
            }
          },
        })}
      />
      <CommandDefaults channelId={channelId} alias={alias} />
    </Stack>
  );
};

export const EditCommandPage = () => {
  const channel = useCurrentChannel();
  const { alias } = useParams({ from: '/channels/$channelId/commands/$alias' });
  const command = useChannelQuery(channel.id, 'commands', channelPath(channel.id, 'commands', alias), commandSchema);
  return (
    <>
      <PageHeader
        back={<BackToCommands channelId={channel.id} />}
        title={command.data ? command.data.aliases.map(aliasLabel).join(', ') : aliasLabel(alias)}
        actions={<GuideLink page="commands" />}
      />
      {command.isPending && <FormSkeleton fields={4} />}
      <ErrorMessage error={command.error} />
      {command.data && <EditCommand key={command.data.id} channelId={channel.id} command={command.data} />}
    </>
  );
};
