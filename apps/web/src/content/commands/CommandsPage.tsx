import { Link } from '@tanstack/react-router';
import { ChevronDown, Download, Pencil, Plus, SquareTerminal, X } from 'lucide-react';
import { Fragment, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { commandSchema, type Command } from '@runge-bot/contracts/channels';
import { useCurrentChannel } from '../../channel/currentChannel';
import { Badge, MethodBadge } from '../../ui/Badge';
import { CommandAliasBadge } from '../../ui/CommandAliasBadge';
import { Button, buttonVariants } from '../../ui/Button';
import { Card } from '../../ui/Card';
import { cn } from '../../ui/cn';
import { ConfirmButton } from '../../ui/ConfirmButton';
import { EmptyState, PageHeader } from '../../ui/layout';
import { ErrorMessage } from '../../ui/messages';
import { Select } from '../../ui/Select';
import { TableSkeleton } from '../../ui/Skeleton';
import { GuideLink, RecipeLink } from '../../docs/GuideLink';
import { RecipeSpotlight } from '../../docs/RecipeSpotlight';
import { GuideHelpLabel, useFirstCreateGuide } from '../FirstCreateGuide';
import { DiscordWarning } from '../discord/DiscordWarning';
import { exportFileName, useExportArchive } from '../exportArchive';
import { channelPath, useChannelQuery, useChannelWrite } from '../resources';
import { useResultToast } from '../resultToast';
import { SearchField, useSearchFilter } from '../searchFilter';
import { aliasLabel, allowedRolesLabel, readRequest, ROLE_DISPLAY_ORDER, roleLabel, type CommandRequest } from './commandForm';

const commandListSchema = z.array(commandSchema);

/** What the list shows: a text to search, and a value per filter ('all' leaves it out). */
interface CommandFilters {
  search: string;
  endpoint: 'all' | 'with' | 'without';
  role: string;
  kind: 'all' | 'command' | 'subcommand';
}

const NO_FILTERS: Omit<CommandFilters, 'search'> = { endpoint: 'all', role: 'all', kind: 'all' };

const matches = (command: Command, { search, endpoint, role, kind }: CommandFilters): boolean => {
  const text = search.trim().toLowerCase().replace(/^!/, '');
  const hasEndpoint = readRequest(command) !== undefined;
  return (!text || [...command.aliases, command.description, command.definition.response]
    .some((value) => value.toLowerCase().includes(text)))
    && (endpoint === 'all' || hasEndpoint === (endpoint === 'with'))
    // A role picks the commands that have it checked; BROADCASTER, those only the broadcaster runs.
    && (role === 'all' || (role === 'BROADCASTER' ? command.allowedRoles.length === 0 : command.allowedRoles.includes(role)))
    && (kind === 'all' || command.isSubcommand === (kind === 'subcommand'));
};

/** Subcommands go last; each group keeps the order the server sent. */
const subcommandsLast = (commands: Command[]): Command[] => [
  ...commands.filter((command) => !command.isSubcommand),
  ...commands.filter((command) => command.isSubcommand),
];

/** The search and the filters of the list. */
const CommandFilterBar = ({ filters, onChange }: { filters: CommandFilters; onChange: (filters: CommandFilters) => void }) => {
  const { t } = useTranslation();
  const set = <K extends keyof CommandFilters>(key: K, value: CommandFilters[K]) => onChange({ ...filters, [key]: value });
  const filtered = Boolean(filters.search) || filters.endpoint !== 'all' || filters.role !== 'all' || filters.kind !== 'all';
  const labelClass = 'text-[13px] font-medium text-fg-soft';
  return (
    <div className="flex flex-wrap items-end gap-3">
      <SearchField
        id="command-search"
        className="min-w-56 flex-[2_1_16rem]"
        label={t('commands.search')}
        placeholder={t('commands.searchPlaceholder')}
        value={filters.search}
        onChange={(value) => set('search', value)}
      />
      <div className="flex min-w-40 flex-[1_1_10rem] flex-col gap-1.5">
        <label className={labelClass} htmlFor="command-filter-endpoint">{t('commands.filters.endpoint')}</label>
        <Select
          id="command-filter-endpoint"
          value={filters.endpoint}
          onValueChange={(value) => set('endpoint', value as CommandFilters['endpoint'])}
          options={[
            { value: 'all', label: t('commands.filters.any') },
            { value: 'with', label: t('commands.filters.withEndpoint') },
            { value: 'without', label: t('commands.filters.withoutEndpoint') },
          ]}
        />
      </div>
      <div className="flex min-w-40 flex-[1_1_10rem] flex-col gap-1.5">
        <label className={labelClass} htmlFor="command-filter-role">{t('commands.filters.role')}</label>
        <Select
          id="command-filter-role"
          value={filters.role}
          onValueChange={(value) => set('role', value)}
          options={[
            { value: 'all', label: t('commands.filters.anyRole') },
            ...ROLE_DISPLAY_ORDER.map((role) => ({ value: role, label: role === 'BROADCASTER' ? t('roles.onlyBroadcaster') : roleLabel(role) })),
          ]}
        />
      </div>
      <div className="flex min-w-40 flex-[1_1_10rem] flex-col gap-1.5">
        <label className={labelClass} htmlFor="command-filter-kind">{t('commands.filters.kind')}</label>
        <Select
          id="command-filter-kind"
          value={filters.kind}
          onValueChange={(value) => set('kind', value as CommandFilters['kind'])}
          options={[
            { value: 'all', label: t('commands.filters.any') },
            { value: 'command', label: t('commands.filters.commands') },
            { value: 'subcommand', label: t('commands.filters.subcommands') },
          ]}
        />
      </div>
      {filtered && (
        <Button variant="ghost" onClick={() => onChange({ ...NO_FILTERS, search: '' })}>
          <X aria-hidden />
          {t('commands.filters.clear')}
        </Button>
      )}
    </div>
  );
};

/** A label and its value in the details of a command. */
const Detail = ({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) => (
  <div className={cn('flex min-w-0 flex-col gap-1', wide && 'sm:col-span-2')}>
    <dt className="text-[11px] font-semibold tracking-wider text-fg-muted uppercase">{label}</dt>
    <dd className="m-0 min-w-0 text-sm text-fg-soft">{children}</dd>
  </div>
);

const Code = ({ children }: { children: ReactNode }) => (
  <code className="rounded-md bg-bg px-1.5 py-0.5 font-mono text-[12.5px] [overflow-wrap:anywhere] text-fg-soft">{children}</code>
);

/** What a command sends and how it reads its arguments: everything the list does not show. */
const CommandDetails = ({ command, request }: { command: Command; request?: CommandRequest }) => {
  const { t } = useTranslation();
  const { argumentSeparator, optionalArguments } = command.definition;
  const headers = Object.entries(request?.headers ?? {});
  return (
    <dl className="m-0 grid gap-x-6 gap-y-4 rounded-xl border border-line bg-bg/60 p-4 sm:grid-cols-2">
      {request && (
        <>
          <Detail label={t('commands.details.endpoint')} wide>
            <span className="flex min-w-0 items-center gap-2">
              <MethodBadge method={request.method ?? 'GET'} />
              <Code>{request.url}</Code>
            </span>
          </Detail>
          <Detail label={t('commands.details.headers')}>
            {headers.length === 0 ? <span className="text-fg-muted">{t('commands.details.none')}</span> : (
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {headers.map(([name, value]) => (
                  <li key={name} className="flex min-w-0 flex-wrap gap-1.5">
                    <span className="font-mono text-[12.5px] text-accent">{name}:</span>
                    <Code>{value}</Code>
                  </li>
                ))}
              </ul>
            )}
          </Detail>
          <Detail label={t('commands.details.onError')}>{request.error || <span className="text-fg-muted">—</span>}</Detail>
          <Detail label={t('commands.details.body')} wide>
            {request.body === undefined ? <span className="text-fg-muted">{t('commands.details.noBody')}</span> : (
              <pre className="m-0 max-h-64 overflow-auto rounded-lg border border-line bg-bg p-3 font-mono text-[12.5px] leading-relaxed text-fg-soft">
                {JSON.stringify(request.body, null, 2)}
              </pre>
            )}
          </Detail>
        </>
      )}
      <Detail label={t('commands.details.optional')}>
        {optionalArguments?.length ? optionalArguments.map((argument) => <Code key={argument}>{argument}</Code>).reduce<ReactNode[]>(
          (all, each, index) => (index ? [...all, ' ', each] : [each]), [],
        ) : <span className="text-fg-muted">{t('commands.details.none')}</span>}
      </Detail>
      <Detail label={t('commands.details.separator')}>
        {argumentSeparator === ' ' ? <span className="text-fg-muted">{t('commands.details.spaces')}</span> : <Code>{argumentSeparator ?? '/'}</Code>}
      </Detail>
    </dl>
  );
};

const COLUMNS = 5;

const CommandRow = ({ channelId, canExport, command }: { channelId: string; canExport: boolean; command: Command }) => {
  const { t } = useTranslation();
  const remove = useChannelWrite(channelId, 'commands');
  const [open, setOpen] = useState(false);
  const exporter = useExportArchive();
  const { report } = useResultToast();
  const [alias] = command.aliases;
  const name = command.aliases.map(aliasLabel).join(', ');
  const request = readRequest(command);
  const detailsId = `command-${command.id}-details`;
  // Removing an alias keeps the command while it has others: delete them all, one after the other.
  const removeAll = async () => {
    for (const each of command.aliases) await remove.mutateAsync({ path: channelPath(channelId, 'commands', each), method: 'DELETE' });
  };
  return (
    <>
      <tr>
        <td data-label={t('commands.columns.command')}>
          <span className="flex flex-wrap items-center gap-1.5">
            {command.aliases.slice(0, -1).map((each, index) => (
              <Fragment key={each}>
                {index > 0 && <span className="sr-only">, </span>}
                <CommandAliasBadge>{aliasLabel(each)}</CommandAliasBadge>
              </Fragment>
            ))}
            {/* The last one and what follows it wrap together, so the warning is never alone on its line. */}
            <span className="inline-flex max-w-full items-center gap-1.5">
              {command.aliases.length > 1 && <span className="sr-only">, </span>}
              <CommandAliasBadge>{aliasLabel(command.aliases.at(-1)!)}</CommandAliasBadge>
              {command.isSubcommand && <> <Badge>{t('commands.subcommand')}</Badge></>}
              <DiscordWarning config={command.definition.discord} />
            </span>
          </span>
        </td>
        <td data-label={t('commands.columns.response')}>
          {request && (
            <span className="mb-1.5 flex min-w-0 items-center gap-2">
              <MethodBadge method={request.method ?? 'GET'} />
              <span className="truncate font-mono text-xs text-fg-muted" title={request.url}>{request.url}</span>
            </span>
          )}
          <span className="font-mono text-[13px] [overflow-wrap:anywhere] text-fg-soft">{command.definition.response}</span>
        </td>
        <td data-label={t('commands.columns.role')} className="text-fg-soft">{allowedRolesLabel(command.allowedRoles)}</td>
        <td data-label={t('common.description')} className="[overflow-wrap:anywhere] text-fg-soft">{command.description || <span className="text-fg-muted">—</span>}</td>
        <td data-actions="">
          <div className="flex justify-end gap-1">
            {canExport && (
              <Button
                variant="ghost"
                size="iconSm"
                aria-label={t('commands.exportLabel', { command: aliasLabel(alias) })}
                title={t('commands.export')}
                disabled={exporter.pending}
                onClick={() => void exporter.download(channelPath(channelId, 'export', 'commands', alias), exportFileName(alias))}
              >
                <Download aria-hidden />
              </Button>
            )}
            <Button
              variant="ghost"
              size="iconSm"
              aria-expanded={open}
              aria-controls={open ? detailsId : undefined}
              aria-label={t('commands.detailsOf', { command: aliasLabel(alias) })}
              title={open ? t('commands.hideDetails') : t('commands.showDetails')}
              onClick={() => setOpen(!open)}
            >
              <ChevronDown className={cn('transition-transform', open && 'rotate-180')} aria-hidden />
            </Button>
            <Link
              className={buttonVariants({ variant: 'secondary', size: 'iconSm' })}
              to="/channels/$channelId/commands/$alias"
              params={{ channelId: String(channelId), alias }}
              aria-label={t('commands.editLabel', { command: aliasLabel(alias) })}
              title={t('common.edit')}
            >
              <Pencil aria-hidden />
            </Link>
            <ConfirmButton
              iconOnly
              label={t('commands.deleteLabel', { command: aliasLabel(alias) })}
              question={t('commands.deleteQuestion', { names: name })}
              pending={remove.isPending}
              onConfirm={() => void report(removeAll(), t('toast.commandDeleted', { name }))}
            />
          </div>
        </td>
      </tr>
      {open && (
        <tr id={detailsId} aria-label={t('commands.detailsOf', { command: name })}>
          <td colSpan={COLUMNS} className="pt-0">
            <CommandDetails command={command} request={request} />
          </td>
        </tr>
      )}
    </>
  );
};

/** The channel's commands: search, open one to edit it, or delete it. */
export const CommandsPage = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  const firstCreate = useFirstCreateGuide(String(channel.id), 'commands');
  const [search, setSearch] = useSearchFilter();
  const [facetFilters, setFacetFilters] = useState(NO_FILTERS);
  const filters: CommandFilters = { ...facetFilters, search };
  const setFilters = ({ search: nextSearch, ...rest }: CommandFilters) => {
    setSearch(nextSearch);
    setFacetFilters(rest);
  };
  const commands = useChannelQuery(channel.id, 'commands', channelPath(channel.id, 'commands'), commandListSchema);
  const shown = subcommandsLast((commands.data ?? []).filter((command) => matches(command, filters)));
  const help = (
    <Link className={buttonVariants({ variant: 'secondary' })} to="/channels/$channelId/commands/new" params={{ channelId: String(channel.id) }} onClick={firstCreate.openThere}><GuideHelpLabel /></Link>
  );
  const newCommand = (
    <Link className={buttonVariants({ variant: 'primary' })} to="/channels/$channelId/commands/new" params={{ channelId: String(channel.id) }} onClick={firstCreate.begin}>
      <Plus aria-hidden />
      {t('commands.new')}
    </Link>
  );

  return (
    <>
      <PageHeader
        title={t('commands.title')}
        description={t('commands.description')}
        actions={<><GuideLink page="commands" /><RecipeLink group="basics" />{help}{newCommand}</>}
      />
      <RecipeSpotlight group="basics" topic="commands" />
      <Card aria-label={t('commands.title')}>
        <CommandFilterBar filters={filters} onChange={setFilters} />
        {commands.isPending && <TableSkeleton />}
        <ErrorMessage error={commands.error} />
        {commands.data?.length === 0 && (
          <EmptyState icon={<SquareTerminal />} title={t('commands.emptyTitle')} action={newCommand} secondaryAction={<RecipeLink group="basics" />}>
            {t('commands.emptyText')}
          </EmptyState>
        )}
        {commands.data && commands.data.length > 0 && shown.length === 0 && <p className="m-0 text-sm text-fg-muted">{t('commands.noMatch')}</p>}
        {shown.length > 0 && (
          <div className="data-table-wrap">
            <table className="data-table">
              <colgroup>
                <col className="w-[18%]" />
                <col />
                <col className="w-[13%]" />
                <col className="w-[18%]" />
                <col className="w-[156px]" />
              </colgroup>
              <thead>
                <tr><th>{t('commands.columns.command')}</th><th>{t('commands.columns.response')}</th><th>{t('commands.columns.role')}</th><th>{t('common.description')}</th><th><span className="visually-hidden">{t('common.actions')}</span></th></tr>
              </thead>
              <tbody>
                {shown.map((command) => <CommandRow key={command.id} channelId={channel.id} canExport={channel.access === 'broadcaster'} command={command} />)}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
};
