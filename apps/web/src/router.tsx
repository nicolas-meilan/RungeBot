import {
  createRootRoute, createRoute, createRouter, lazyRouteComponent, Link, Navigate, Outlet, useRouterState, type RouterHistory,
} from '@tanstack/react-router';
import type { Session } from '@runge-bot/contracts/session';
import { AboutPage } from './about/AboutPage';
import { PanelDialogsProvider, useOpenPanelDialog } from './about/PanelDialogs';
import { ChannelHome } from './channel/ChannelHome';
import { useEffect, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { CurrentChannelContext, useCurrentChannel } from './channel/currentChannel';
import { PanelEventsProvider } from './events/panelEvents';
import { applyAccountLanguage } from './i18n';
import { Shell } from './layout/Shell';
import { LoginPage } from './session/LoginPage';
import { useSession } from './session/session';
import { TermsPage } from './session/TermsPage';
import { UsernamePage } from './session/UsernamePage';
import { LEGAL_VERSION } from './about/aboutInfo';
import { PanelTelemetry } from './telemetry/PanelTelemetry';
import { capturePanelError } from './telemetry/telemetryClient';
import { SetupPage } from './setup/SetupPage';
import { AuthCard, AuthLayout } from './ui/AuthLayout';
import { Card } from './ui/Card';
import { ErrorMessage, Loading } from './ui/messages';
import { PageSkeleton } from './ui/Skeleton';
import { ToastProvider } from './ui/Toast';

// The pages of a channel load when they are first opened; the login, the menu, and the channel's home come with the panel.
const CommandsPage = lazyRouteComponent(() => import('./content/commands/CommandsPage'), 'CommandsPage');
const NewCommandPage = lazyRouteComponent(() => import('./content/commands/CommandEditor'), 'NewCommandPage');
const EditCommandPage = lazyRouteComponent(() => import('./content/commands/CommandEditor'), 'EditCommandPage');
const ReactionsPage = lazyRouteComponent(() => import('./content/reactions/ReactionsPage'), 'ReactionsPage');
const NewReactionPage = lazyRouteComponent(() => import('./content/reactions/ReactionEditor'), 'NewReactionPage');
const EditReactionPage = lazyRouteComponent(() => import('./content/reactions/ReactionEditor'), 'EditReactionPage');
const EventsPage = lazyRouteComponent(() => import('./content/events/EventsPage'), 'EventsPage');
const NewRewardEventPage = lazyRouteComponent(() => import('./content/events/EventEditor'), 'NewRewardEventPage');
const EditEventPage = lazyRouteComponent(() => import('./content/events/EventEditor'), 'EditEventPage');
const TimersPage = lazyRouteComponent(() => import('./content/timers/TimersPage'), 'TimersPage');
const NewTimerPage = lazyRouteComponent(() => import('./content/timers/TimerEditor'), 'NewTimerPage');
const EditTimerPage = lazyRouteComponent(() => import('./content/timers/TimerEditor'), 'EditTimerPage');
const ListsPage = lazyRouteComponent(() => import('./content/lists/ListsPage'), 'ListsPage');
const ListPage = lazyRouteComponent(() => import('./content/lists/ListPage'), 'ListPage');
const VariablesPage = lazyRouteComponent(() => import('./content/variables/VariablesPage'), 'VariablesPage');
const SettingsPage = lazyRouteComponent(() => import('./channelAdmin/SettingsPage'), 'SettingsPage');
const AiSettingsPage = lazyRouteComponent(() => import('./channelAdmin/SettingsPage'), 'AiSettingsPage');
const DiscordPage = lazyRouteComponent(() => import('./channelAdmin/DiscordPage'), 'DiscordPage');
const OverlayPage = lazyRouteComponent(() => import('./content/overlay/OverlayPage'), 'OverlayPage');
const GiveawaysPage = lazyRouteComponent(() => import('./content/giveaways/GiveawaysPage'), 'GiveawaysPage');
const MusicPage = lazyRouteComponent(() => import('./content/music/MusicPage'), 'MusicPage');
const ExportImportPage = lazyRouteComponent(() => import('./channelAdmin/ExportImportPage'), 'ExportImportPage');
const BotPage = lazyRouteComponent(() => import('./channel/BotPage'), 'BotPage');
// The documentation is public (no session) and loads apart from the panel.
const DocsLayout = lazyRouteComponent(() => import('./docs/DocsPages'), 'DocsLayout');
const DocsIndexPage = lazyRouteComponent(() => import('./docs/DocsPages'), 'DocsIndexRoute');
const DocsPage = lazyRouteComponent(() => import('./docs/DocsPages'), 'DocsPageRoute');
const DocsRecipePage = lazyRouteComponent(() => import('./docs/DocsPages'), 'RecipeRoute');

/** The public pages, which need no session: the documentation and About. */
const isPublicPath = (pathname: string): boolean => pathname === '/docs' || pathname.startsWith('/docs/') || pathname === '/about';

/** With a session, /about (the desktop app's menus open it) shows the panel with About over it. */
const AboutOverPanel = () => {
  const openDialog = useOpenPanelDialog();
  useEffect(() => openDialog('about'), [openDialog]);
  return <Navigate to="/" replace />;
};

/**
 * Nothing of the panel shows without a session; an account accepts the terms (again when they change), then a new one
 * chooses its username, before anything else. The documentation and About are public.
 */
const GatedPage = () => {
  // The path of what the Outlet draws, not of the address: while a page changes the address is already the next one, and
  // the gate would take the providers, or the session, away from the page still on screen.
  const pathname = useRouterState({ select: (state) => state.matches.at(-1)?.pathname ?? state.location.pathname });
  const session = useSession();
  const userId = session.data?.user.id;
  // Each person keeps their own language in this browser.
  useEffect(() => {
    if (userId !== undefined) applyAccountLanguage(userId);
  }, [userId]);
  if (pathname === '/about') {
    if (session.isPending) return <AuthLayout className="grid place-items-center"><Loading /></AuthLayout>;
    if (session.data?.user.usernameChosen) return <AboutOverPanel />;
  }
  if (isPublicPath(pathname)) return <Outlet />;
  if (session.isPending) return <AuthLayout className="grid place-items-center"><Loading /></AuthLayout>;
  if (session.isError) return <AuthLayout><ErrorMessage error={session.error} /></AuthLayout>;
  if (!session.data) return <LoginPage />;
  const { user } = session.data;
  if (user.termsAcceptedVersion !== LEGAL_VERSION) return <TermsPage acceptedVersion={user.termsAcceptedVersion} shareStats={user.shareStats} />;
  if (!user.usernameChosen) return <UsernamePage />;
  return (
    <PanelEventsProvider>
      <PanelTelemetry session={session.data} />
      <ToastProvider>
        <Outlet />
      </ToastProvider>
    </PanelEventsProvider>
  );
};

/** The gate, with the About and Donations dialogs around every page. */
const SessionGate = () => <PanelDialogsProvider><GatedPage /></PanelDialogsProvider>;

/** Below the gate there is always a session. */
const useLoggedInSession = (): Session => useSession().data!;

/** The first channel of the session, or adding one. */
const Home = () => {
  const session = useLoggedInSession();
  const [first] = session.channels;
  if (first) return <Navigate to="/channels/$channelId" params={{ channelId: String(first.id) }} replace />;
  return <Navigate to="/setup" replace />;
};

const Setup = () => <SetupPage session={useLoggedInSession()} />;

const ChannelLayout = () => {
  const { t } = useTranslation();
  const session = useLoggedInSession();
  const { channelId } = channelRoute.useParams();
  const channel = session.channels.find((option) => String(option.id) === channelId);
  if (!channel && session.channels[0]) {
    return <Navigate to="/channels/$channelId" params={{ channelId: String(session.channels[0].id) }} replace />;
  }
  return (
    <Shell session={session} channel={channel}>
      {channel ? (
        <CurrentChannelContext.Provider value={channel}>
          <Outlet />
        </CurrentChannelContext.Provider>
      ) : (
        <Card aria-labelledby="not-found-title" className="max-w-lg">
          <h1 id="not-found-title" className="m-0 text-xl font-bold">{t('notFound.channelTitle')}</h1>
          <p className="mt-2 mb-0 text-sm text-fg-muted">{t('notFound.channelText')}</p>
        </Card>
      )}
    </Shell>
  );
};

/** A page only the broadcaster can use (the API refuses moderators with 403 anyway). */
const BroadcasterOnly = ({ children }: { children: ReactNode }) => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  if (channel.access === 'broadcaster') return children;
  return (
    <Card aria-labelledby="broadcaster-only-title" className="max-w-lg">
      <h1 id="broadcaster-only-title" className="m-0 text-xl font-bold">{t('notFound.broadcasterOnlyTitle')}</h1>
      <p className="mt-2 mb-0 text-sm text-fg-muted">{t('notFound.broadcasterOnlyText')}</p>
    </Card>
  );
};

const Variables = () => <BroadcasterOnly><VariablesPage /></BroadcasterOnly>;
const Settings = () => <BroadcasterOnly><SettingsPage /></BroadcasterOnly>;
const Discord = () => <BroadcasterOnly><DiscordPage /></BroadcasterOnly>;
const AiSettings = () => <BroadcasterOnly><AiSettingsPage /></BroadcasterOnly>;
const Overlay = () => <BroadcasterOnly><OverlayPage /></BroadcasterOnly>;
const ExportImport = () => <BroadcasterOnly><ExportImportPage /></BroadcasterOnly>;
const BotSection = () => <BroadcasterOnly><BotPage /></BroadcasterOnly>;

const NotFound = () => {
  const { t } = useTranslation();
  return (
    <AuthLayout>
      <AuthCard aria-labelledby="page-not-found-title" className="items-center text-center">
        <h1 id="page-not-found-title" className="m-0 text-2xl font-bold">{t('notFound.pageTitle')}</h1>
        <Link to="/">{t('notFound.pageLink')}</Link>
      </AuthCard>
    </AuthLayout>
  );
};

const searchFilter = (raw: Record<string, unknown>): { search?: string } => (
  typeof raw.search === 'string' && raw.search ? { search: raw.search } : {}
);

/** The trigger a link selects in the overlay editor (ui/TargetLink). */
const overlayTrigger = (raw: Record<string, unknown>): { trigger?: string } => (
  typeof raw.trigger === 'string' && raw.trigger ? { trigger: raw.trigger } : {}
);

const rootRoute = createRootRoute({ component: SessionGate });
const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: Home });
const setupRoute = createRoute({ getParentRoute: () => rootRoute, path: '/setup', component: Setup });
const channelRoute = createRoute({ getParentRoute: () => rootRoute, path: '/channels/$channelId', component: ChannelLayout });
const channelHomeRoute = createRoute({ getParentRoute: () => channelRoute, path: '/', component: ChannelHome });
const commandsRoute = createRoute({ getParentRoute: () => channelRoute, path: '/commands', validateSearch: searchFilter, component: CommandsPage });
const newCommandRoute = createRoute({ getParentRoute: () => channelRoute, path: '/commands/new', component: NewCommandPage });
const editCommandRoute = createRoute({ getParentRoute: () => channelRoute, path: '/commands/$alias', component: EditCommandPage });
const eventsRoute = createRoute({ getParentRoute: () => channelRoute, path: '/events', validateSearch: searchFilter, component: EventsPage });
const newEventRoute = createRoute({ getParentRoute: () => channelRoute, path: '/events/new', component: NewRewardEventPage });
const editEventRoute = createRoute({ getParentRoute: () => channelRoute, path: '/events/$sourceType/$eventKey', component: EditEventPage });
const reactionsRoute = createRoute({ getParentRoute: () => channelRoute, path: '/reactions', validateSearch: searchFilter, component: ReactionsPage });
const newReactionRoute = createRoute({ getParentRoute: () => channelRoute, path: '/reactions/new', component: NewReactionPage });
const editReactionRoute = createRoute({ getParentRoute: () => channelRoute, path: '/reactions/$reactionId', component: EditReactionPage });
const timersRoute = createRoute({ getParentRoute: () => channelRoute, path: '/timers', validateSearch: searchFilter, component: TimersPage });
const newTimerRoute = createRoute({ getParentRoute: () => channelRoute, path: '/timers/new', component: NewTimerPage });
const editTimerRoute = createRoute({ getParentRoute: () => channelRoute, path: '/timers/$name', component: EditTimerPage });
const listsRoute = createRoute({ getParentRoute: () => channelRoute, path: '/lists', validateSearch: searchFilter, component: ListsPage });
const listRoute = createRoute({ getParentRoute: () => channelRoute, path: '/lists/$name', component: ListPage });
const variablesRoute = createRoute({ getParentRoute: () => channelRoute, path: '/variables', component: Variables });
const settingsRoute = createRoute({ getParentRoute: () => channelRoute, path: '/settings', component: Settings });
const discordRoute = createRoute({ getParentRoute: () => channelRoute, path: '/discord', component: Discord });
const aiSettingsRoute = createRoute({ getParentRoute: () => channelRoute, path: '/ai', component: AiSettings });
const overlayRoute = createRoute({ getParentRoute: () => channelRoute, path: '/overlay', validateSearch: overlayTrigger, component: Overlay });
const musicRoute = createRoute({ getParentRoute: () => channelRoute, path: '/music', component: MusicPage });
const giveawaysRoute = createRoute({ getParentRoute: () => channelRoute, path: '/giveaways', component: GiveawaysPage });
const exportImportRoute = createRoute({ getParentRoute: () => channelRoute, path: '/data', component: ExportImport });
const botRoute = createRoute({ getParentRoute: () => channelRoute, path: '/bot', component: BotSection });
const docsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/docs', component: DocsLayout });
const docsIndexRoute = createRoute({ getParentRoute: () => docsRoute, path: '/', component: DocsIndexPage });
const docsPageRoute = createRoute({ getParentRoute: () => docsRoute, path: '/$page', component: DocsPage });
const aboutRoute = createRoute({ getParentRoute: () => rootRoute, path: '/about', component: AboutPage });
const docsRecipeRoute = createRoute({ getParentRoute: () => docsRoute, path: '/recipes/$recipeId', component: DocsRecipePage });
const routeTree = rootRoute.addChildren([
  docsRoute.addChildren([docsIndexRoute, docsPageRoute, docsRecipeRoute]),
  aboutRoute,
  homeRoute,
  setupRoute,
  channelRoute.addChildren([
    channelHomeRoute,
    commandsRoute, newCommandRoute, editCommandRoute,
    eventsRoute, newEventRoute, editEventRoute,
    reactionsRoute, newReactionRoute, editReactionRoute,
    timersRoute, newTimerRoute, editTimerRoute,
    listsRoute, listRoute,
    variablesRoute,
    botRoute, settingsRoute, discordRoute, aiSettingsRoute, overlayRoute, musicRoute, giveawaysRoute, exportImportRoute,
  ]),
]);

/**
 * Each page waits in its own Suspense (a pending component makes the router add one per route), so
 * while a page's code loads only the page shows a skeleton: the menu around it stays. A link the
 * pointer rests on (or the keyboard focuses) loads its page's code beforehand.
 */
export const createAppRouter = (history?: RouterHistory) => createRouter({
  routeTree,
  history,
  defaultNotFoundComponent: NotFound,
  defaultPendingComponent: PageSkeleton,
  defaultPreload: 'intent',
  // A page that breaks: reported (redacted) when the panel sends its statistics.
  defaultOnCatch: (error) => capturePanelError(error, { source: 'render' }),
});

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
