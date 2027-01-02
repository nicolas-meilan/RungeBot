import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useRouterState } from '@tanstack/react-router';
import { ChevronDown, Plus, SlidersHorizontal, SquareTerminal, X } from 'lucide-react';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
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
import { cn } from '../../ui/cn';
import { Checkbox, Field, Input } from '../../ui/form';
import { BackIcon, backLinkClass, PageHeader, Stack } from '../../ui/layout';
import { ErrorMessage, explainError } from '../../ui/messages';
import { FormSkeleton } from '../../ui/Skeleton';
import { Select } from '../../ui/Select';
import { useToast } from '../../ui/Toast';
import { GuideLink } from '../../docs/GuideLink';
import type { TemplateContext } from '../../docs/model';
import { TemplateHelp, useTemplateField } from '../../docs/TemplateHelp';
import { TemplateAssist } from '../template/TemplateAssist';
import { TemplateField } from '../template/TemplateField';
import { DiscordFields } from '../discord/DiscordFields';
import { onlyDiscordAllowed } from '../discord/useDiscord';
import { CommandCounter } from './CommandCounter';
import { channelPath, useChannelQuery } from '../resources';
import { useItemForm } from '../useItemForm';
import { firstCommandInitial } from './FirstCommandCoach';
import { FirstCreateCoach, GuideHelpButton, useFirstCreateGuide } from '../FirstCreateGuide';
import { CommandArguments } from './CommandArguments';
import { CommandDefaults } from './CommandDefaults';
import {
  aliasLabel, argumentNames, EMPTY_COMMAND_FORM, REQUEST_METHODS, toCommandBody, toCommandForm, words, type CommandForm, type Header,
} from './commandForm';
import { callsSubcommand, fitSubcommands, isSameDefinition, type TwitchPreset } from './twitchPresets';
import { RoleChoice } from './RoleChoice';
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

/** Whether the text shows the command's own counter, and not only that of another. */
const showsCounter = (text: string): boolean => /(?<![\w.])COUNTER(?![\w.])/.test(text);

/** What only some commands need: whoever starts out does not have to see it. */
const usesAdvanced = ({ hasRequest, isSubcommand, discord }: CommandForm): boolean => hasRequest || isSubcommand || discord;

/** Default values are for a given argument, or for a request: without either there is nothing to set. */
const canHaveDefaults = (form: CommandForm): boolean => form.hasRequest || argumentNames(form).length > 0;

/** The last line of the command's card, which opens the advanced fields under it. */
const AdvancedSection = ({ open, onOpenChange, children }: { open: boolean; onOpenChange: (open: boolean) => void; children: ReactNode }) => {
  const { t } = useTranslation();
  const id = useId();
  return (
    <div className="-mx-5 -mb-5 border-t border-line sm:-mx-6 sm:-mb-6">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        className={cn('flex w-full cursor-pointer items-center gap-3 border-0 bg-transparent px-5 py-4 text-left transition-colors hover:bg-active focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent sm:px-6', !open && 'rounded-b-2xl')}
        onClick={() => onOpenChange(!open)}
      >
        <SlidersHorizontal className="size-4 shrink-0 text-fg-muted" aria-hidden />
        <span className="text-sm font-semibold text-fg">{t('commandEditor.advanced.title')}</span>
        {!open && <span className="min-w-0 truncate text-[13px] text-fg-muted">{t('commandEditor.advanced.summary')}</span>}
        <ChevronDown className={cn('ml-auto size-4 shrink-0 text-fg-muted transition-transform', open && 'rotate-180')} aria-hidden />
      </button>
      {open && <div id={id} className="flex flex-col gap-2 px-5 pb-5 sm:px-6 sm:pb-6">{children}</div>}
    </div>
  );
};

/**
 * The desktop app has one window, so reading the documentation leaves the editor: the changes wait as a draft.
 * The key is the command's, never the address, which changes before the page does.
 */
const draftKeyOf = (channelId: string, commandId?: number): string => `command-draft:/channels/${channelId}/commands/${commandId ?? 'new'}`;

/** The draft of a command, unless the command changed since it was written. */
const readDraft = (key: string, initial: CommandForm, isNew: boolean): CommandForm | undefined => {
  if (!getDesktopBridge()) return undefined;
  try {
    const draft = JSON.parse(sessionStorage.getItem(key) ?? 'null') as { baseline: CommandForm; form: CommandForm } | null;
    return draft && (isNew || JSON.stringify(draft.baseline) === JSON.stringify(initial)) ? draft.form : undefined;
  } catch { return undefined; }
};

/** The fields of a command. The server checks the rules and answers with the chat's message. */
const CommandFormView = ({ commandId, stored, initial, submitLabel, onSave, onError, saving, firstTime = false, onVariablesOpenChange }: {
  /** The command being edited; none for a new one. */
  commandId?: number;
  /** As the channel has it now, for its counter. */
  stored?: Command;
  initial: CommandForm;
  /** A new command: the help shows how to write it, not only its links. */
  firstTime?: boolean;
  onVariablesOpenChange?: (open: boolean) => void;
  submitLabel: string;
  /** Sends the command, and calls `markSaved` once it is stored, or `markFailed` when it was not. */
  onSave: (save: CommandSave, markSaved: () => void, markFailed: () => void) => void;
  /** What the form could not read (JSON), before it is sent. */
  onError: (message: string) => void;
  saving: boolean;
}) => {
  const { t } = useTranslation();
  const id = useId();
  const channel = useCurrentChannel();
  const storedCommands = useChannelQuery(channel.id, 'commands', channelPath(channel.id, 'commands'), commandListSchema);
  const draftKey = draftKeyOf(channel.id, commandId);
  const [draft] = useState(() => readDraft(draftKey, initial, commandId === undefined));
  const { form, baseline, dirty, setForm, set, markSaved } = useItemForm(initial, draft);
  const [advancedOpen, setAdvancedOpen] = useState(() => usesAdvanced(form));
  useEffect(() => {
    if (!getDesktopBridge()) return;
    if (dirty) sessionStorage.setItem(draftKey, JSON.stringify({ baseline, form }));
    else sessionStorage.removeItem(draftKey);
  }, [draftKey, baseline, form, dirty]);
  const responseContexts: TemplateContext[] = form.hasRequest ? ['command', 'response'] : ['command'];
  const { field: responseField, target: responseTarget } = useTemplateField();
  const { field: urlField, target: urlTarget } = useTemplateField();
  const { field: bodyField, target: bodyTarget } = useTemplateField();
  const { field: errorField, target: errorTarget } = useTemplateField();

  // The error may be of a field that is closed.
  const showAdvanced = () => setAdvancedOpen((open) => open || usesAdvanced(form));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    try {
      onSave({ body: toCommandBody(form), subcommands: form.preset?.subcommands ?? [] }, () => markSaved(form), showAdvanced);
    } catch (error) {
      showAdvanced();
      onError(error instanceof Error ? error.message : String(error));
    }
  };

  const applyPreset = (preset: TwitchPreset) => {
    const { command, subcommands, needsBotMod = false, needsNewLogin = false } = fitSubcommands(preset, storedCommands.data ?? []);
    const filled = toCommandForm(command);
    setForm({ ...filled, preset: { definition: command.definition, subcommands, needsBotMod, needsNewLogin } });
    setAdvancedOpen(usesAdvanced(filled));
  };
  // The command that already has one of the names the preset is about to use.
  const typedAliases = words(form.aliases.toLowerCase()).map((alias) => alias.replace(/^!/, ''));
  const nameOwner = form.preset && storedCommands.data?.find(({ aliases }) => aliases.some((alias) => typedAliases.includes(alias)));
  const takenName = nameOwner?.aliases.find((alias) => typedAliases.includes(alias));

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
      <form className="flex min-w-0 flex-col gap-5" onSubmit={submit} aria-label={t('commandEditor.formLabel')}>
      <Card>
        <CardHeader title={t('commandEditor.commandSection.title')} icon={<SquareTerminal aria-hidden />} description={t('commandEditor.commandSection.description')} />
        <Field label={t('commandEditor.aliases')} htmlFor={`${id}-aliases`} hint={t('commandEditor.aliasesHint')}>
          <Input id={`${id}-aliases`} data-first-create="commands-name" className="font-mono" spellCheck={false} value={form.aliases} onChange={(event) => set('aliases', event.target.value)} required />
        </Field>
        <RoleChoice id={`${id}-roles`} allowedRoles={form.allowedRoles} onChange={(allowedRoles) => set('allowedRoles', allowedRoles)} />
        <Field
          label={t('commandEditor.response')}
          labelAction={<span data-first-create={firstTime ? 'commands-variables' : undefined}><TemplateHelp contexts={responseContexts} target={responseTarget} firstCreatePanelTarget={firstTime ? 'commands-variablesPanel' : undefined} onOpenChange={onVariablesOpenChange} /></span>}
          htmlFor={`${id}-response`}
          hint={form.hasRequest ? t('commandEditor.responseRequestHint') : undefined}
        >
          <TemplateField ref={responseField} id={`${id}-response`} label={t('commandEditor.response')} contexts={responseContexts} data-first-create="commands-reply" value={form.response} onChange={(value) => set('response', value)} required={!onlyDiscordAllowed(form)} />
        </Field>
        <TemplateAssist
          channelId={channel.id}
          input={{ kind: 'command', text: form.response, hasRequest: form.hasRequest, alias: stored?.aliases[0] }}
          target={responseTarget}
          onFix={(text) => set('response', text)}
          aside={stored && showsCounter(form.response) && <CommandCounter channelId={channel.id} alias={stored.aliases[0]!} counter={stored.counter} />}
        />
        <CommandArguments form={form} onChange={set} />
        <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_16rem]">
          <Field label={t('common.description')} htmlFor={`${id}-description`} hint={t('commandEditor.descriptionHint')}>
            <Input id={`${id}-description`} value={form.description} onChange={(event) => set('description', event.target.value)} />
          </Field>
          <Field label={t('commandEditor.cooldown')} htmlFor={`${id}-cooldown`} hint={t('commandEditor.cooldownHint')}>
            <Input id={`${id}-cooldown`} type="number" min={0} max={86400} step={1} placeholder="0" value={form.cooldownSeconds} onChange={(event) => set('cooldownSeconds', event.target.value)} />
          </Field>
        </div>
        <AdvancedSection open={advancedOpen} onOpenChange={setAdvancedOpen}>
          <DiscordFields form={form} onChange={(field, value) => set(field, value as never)} contexts={responseContexts} preview={{ kind: 'command', text: form.discordMessage, hasRequest: form.hasRequest, alias: stored?.aliases[0] }} />
          <Checkbox checked={form.hasRequest} onChange={(event) => set('hasRequest', event.target.checked)}>
            {t('commandEditor.hasRequest')}
          </Checkbox>
          {form.hasRequest && (
            <fieldset className="m-0 flex flex-col gap-4 rounded-xl border border-line bg-bg/40 p-4">
              <legend className="sr-only">{t('commandEditor.requestLegend')}</legend>
              <div className="grid gap-4 sm:grid-cols-[140px_minmax(0,1fr)]">
                {/* As tall as the URL's label with its button, so both controls stay in one line. */}
                <Field label={t('commandEditor.method')} htmlFor={`${id}-method`} className="sm:[&>label]:flex sm:[&>label]:h-7 sm:[&>label]:items-center">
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
          <Checkbox checked={form.isSubcommand} onChange={(event) => set('isSubcommand', event.target.checked)}>
            {t('commandEditor.subcommand')}
          </Checkbox>
        </AdvancedSection>
      </Card>

      {/* Only the button floats: what is beside it can still be seen and clicked. Where the AI helper's button would cover it, it makes room for it. */}
      <div className="pointer-events-none sticky bottom-4 z-10 flex justify-end max-[1760px]:mr-(--helper-space,0px)">
        <Button type="submit" variant="primary" className="pointer-events-auto shadow-pop" disabled={saving} data-first-create="commands-save">{submitLabel}</Button>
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
  // Closing the guide keeps the text it started with; opened later, only the fields nobody touched take it.
  const initial: CommandForm = tour.opened ? { ...EMPTY_COMMAND_FORM, ...firstCommandInitial(currentLanguage()) } : EMPTY_COMMAND_FORM;
  const showCommandError = (error: unknown) => showToast({
    tone: 'error',
    title: t('toast.commandError.title', { reason: explainError(error) }),
  });
  return (
    <>
      <PageHeader back={<BackToCommands channelId={channel.id} />} title={t('commandEditor.newTitle')} description={t('commandEditor.newDescription')} actions={<><GuideLink page="commands" /><GuideHelpButton channelId={channel.id} resource="commands" /></>} />
      <FirstCreateCoach resource="commands" active={tour.active} again={tour.again} onClose={tour.dismiss} showVariablesPanel={variablesOpen} />
      <CommandFormView
        initial={initial}
        firstTime
        onVariablesOpenChange={setVariablesOpen}
        submitLabel={t('commandEditor.create')}
        saving={save.isPending}
        onError={showCommandError}
        onSave={(body, markSaved, markFailed) => save.mutate(body, {
          onSuccess: (command) => {
            markSaved();
            allowNextUnsavedNavigation();
            tour.complete();
            const alias = command.aliases[0];
            const displayName = aliasLabel(alias);
            showToast({
              tone: 'success',
              title: t('toast.commandAdded.title', { name: displayName }),
              description: t('toast.commandAdded.description'),
              target: { to: '/channels/$channelId/commands/$alias', params: { channelId: String(channel.id), alias } },
              ...(canHaveDefaults(toCommandForm(command)) ? {
                action: {
                  label: t('toast.commandAdded.defaultsAction'),
                  target: { to: '/channels/$channelId/commands/$alias', params: { channelId: String(channel.id), alias }, hash: 'defaultvalues' },
                },
              } : {}),
            });
            void navigate({
              to: '/channels/$channelId/commands',
              params: { channelId: String(channel.id) },
              search: { search: displayName },
            });
          },
          onError: (error) => {
            markFailed();
            showCommandError(error);
          },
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
  const { showToast } = useToast();
  const showSaveError = (error: unknown) => showToast({ tone: 'error', title: t('toast.commandSaveError.title', { reason: explainError(error) }) });

  useEffect(() => {
    const id = decodeURIComponent(hash.replace(/^#/, ''));
    if (id) document.getElementById(id)?.scrollIntoView?.({ behavior: 'smooth' });
  }, [hash]);
  return (
    <Stack>
      <CommandFormView
        commandId={command.id}
        stored={command}
        initial={toCommandForm(command)}
        submitLabel={t('common.save')}
        saving={save.isPending}
        onError={showSaveError}
        onSave={(body, markSaved, markFailed) => save.mutate(body, {
          // The address follows the command when its first alias changed.
          onSuccess: (saved) => {
            markSaved();
            showToast({ tone: 'success', title: t('toast.commandSaved.title', { name: aliasLabel(saved.aliases[0]) }) });
            if (saved.aliases[0] !== alias) {
              allowNextUnsavedNavigation();
              void navigate({ to: '/channels/$channelId/commands/$alias', params: { channelId: String(channelId), alias: saved.aliases[0] }, replace: true });
            }
          },
          onError: (error) => {
            markFailed();
            showSaveError(error);
          },
        })}
      />
      <CommandDefaults channelId={channelId} alias={alias} useful={canHaveDefaults(toCommandForm(command))} />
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
