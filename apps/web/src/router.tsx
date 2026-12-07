import { createRootRoute, createRoute, createRouter, Link, Navigate, Outlet, type RouterHistory } from '@tanstack/react-router';
import type { Session } from '@twitch-bot/contracts/session';
import { ChannelHome } from './channel/ChannelHome';
import { ExportImportPage } from './channelAdmin/ExportImportPage';
import { OverlayPage } from './channelAdmin/OverlayPage';
import { SettingsPage } from './channelAdmin/SettingsPage';
import type { ReactNode } from 'react';
import { CurrentChannelContext, useCurrentChannel } from './channel/currentChannel';
import { EditCommandPage, NewCommandPage } from './content/commands/CommandEditor';
import { CommandsPage } from './content/commands/CommandsPage';
import { EditEventPage, NewRewardEventPage } from './content/events/EventEditor';
import { EventsPage } from './content/events/EventsPage';
import { EditTimerPage, NewTimerPage } from './content/timers/TimerEditor';
import { TimersPage } from './content/timers/TimersPage';
import { ListPage } from './content/lists/ListPage';
import { ListsPage } from './content/lists/ListsPage';
import { VariablesPage } from './content/variables/VariablesPage';
import { PanelEventsProvider } from './events/panelEvents';
import { Shell } from './layout/Shell';
import { LoginPage } from './session/LoginPage';
import { useSession } from './session/session';
import { UsernamePage } from './session/UsernamePage';
import { SetupPage } from './setup/SetupPage';
import { ErrorMessage, Loading } from './ui/messages';
import ui from './ui/ui.module.css';

/** Nothing of the panel shows without a session, and a new account chooses its username first. */
const SessionGate = () => {
  const session = useSession();
  if (session.isPending) return <main className={ui.centered}><Loading /></main>;
  if (session.isError) return <main className={ui.centered}><ErrorMessage error={session.error} /></main>;
  if (!session.data) return <LoginPage />;
  if (!session.data.user.usernameChosen) return <UsernamePage />;
  return <PanelEventsProvider><Outlet /></PanelEventsProvider>;
};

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
  const session = useLoggedInSession();
  const { channelId } = channelRoute.useParams();
  const channel = session.channels.find((option) => String(option.id) === channelId);
  return (
    <Shell session={session} channel={channel}>
      {channel ? (
        <CurrentChannelContext.Provider value={channel}>
          <Outlet />
        </CurrentChannelContext.Provider>
      ) : (
        <section className={`${ui.card} ${ui.narrow}`} aria-labelledby="not-found-title">
          <h1 id="not-found-title" className={ui.cardTitle}>Channel not found</h1>
          <p className={ui.muted}>This channel does not exist or you cannot manage it. Pick one of yours.</p>
        </section>
      )}
    </Shell>
  );
};

/** A page only the broadcaster can use (the API refuses moderators with 403 anyway). */
const BroadcasterOnly = ({ children }: { children: ReactNode }) => {
  const channel = useCurrentChannel();
  if (channel.access === 'broadcaster') return children;
  return (
    <section className={`${ui.card} ${ui.narrow}`} aria-labelledby="broadcaster-only-title">
      <h1 id="broadcaster-only-title" className={ui.cardTitle}>Only the broadcaster</h1>
      <p className={ui.muted}>Only the broadcaster of this channel can use this page.</p>
    </section>
  );
};

const Variables = () => <BroadcasterOnly><VariablesPage /></BroadcasterOnly>;
const Settings = () => <BroadcasterOnly><SettingsPage /></BroadcasterOnly>;
const Overlay = () => <BroadcasterOnly><OverlayPage /></BroadcasterOnly>;
const ExportImport = () => <BroadcasterOnly><ExportImportPage /></BroadcasterOnly>;

const NotFound = () => (
  <main className={ui.centered}>
    <section className={`${ui.card} ${ui.narrow}`} aria-labelledby="page-not-found-title">
      <h1 id="page-not-found-title" className={ui.cardTitle}>Page not found</h1>
      <Link to="/">Go to your channels</Link>
    </section>
  </main>
);

const rootRoute = createRootRoute({ component: SessionGate });
const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: '/', component: Home });
const setupRoute = createRoute({ getParentRoute: () => rootRoute, path: '/setup', component: Setup });
const channelRoute = createRoute({ getParentRoute: () => rootRoute, path: '/channels/$channelId', component: ChannelLayout });
const channelHomeRoute = createRoute({ getParentRoute: () => channelRoute, path: '/', component: ChannelHome });
const commandsRoute = createRoute({ getParentRoute: () => channelRoute, path: '/commands', component: CommandsPage });
const newCommandRoute = createRoute({ getParentRoute: () => channelRoute, path: '/commands/new', component: NewCommandPage });
const editCommandRoute = createRoute({ getParentRoute: () => channelRoute, path: '/commands/$alias', component: EditCommandPage });
const eventsRoute = createRoute({ getParentRoute: () => channelRoute, path: '/events', component: EventsPage });
const newEventRoute = createRoute({ getParentRoute: () => channelRoute, path: '/events/new', component: NewRewardEventPage });
const editEventRoute = createRoute({ getParentRoute: () => channelRoute, path: '/events/$sourceType/$eventKey', component: EditEventPage });
const timersRoute = createRoute({ getParentRoute: () => channelRoute, path: '/timers', component: TimersPage });
const newTimerRoute = createRoute({ getParentRoute: () => channelRoute, path: '/timers/new', component: NewTimerPage });
const editTimerRoute = createRoute({ getParentRoute: () => channelRoute, path: '/timers/$name', component: EditTimerPage });
const listsRoute = createRoute({ getParentRoute: () => channelRoute, path: '/lists', component: ListsPage });
const listRoute = createRoute({ getParentRoute: () => channelRoute, path: '/lists/$name', component: ListPage });
const variablesRoute = createRoute({ getParentRoute: () => channelRoute, path: '/variables', component: Variables });
const settingsRoute = createRoute({ getParentRoute: () => channelRoute, path: '/settings', component: Settings });
const overlayRoute = createRoute({ getParentRoute: () => channelRoute, path: '/overlay', component: Overlay });
const exportImportRoute = createRoute({ getParentRoute: () => channelRoute, path: '/data', component: ExportImport });
const routeTree = rootRoute.addChildren([
  homeRoute,
  setupRoute,
  channelRoute.addChildren([
    channelHomeRoute,
    commandsRoute, newCommandRoute, editCommandRoute,
    eventsRoute, newEventRoute, editEventRoute,
    timersRoute, newTimerRoute, editTimerRoute,
    listsRoute, listRoute,
    variablesRoute,
    settingsRoute, overlayRoute, exportImportRoute,
  ]),
]);

export const createAppRouter = (history?: RouterHistory) => createRouter({ routeTree, history, defaultNotFoundComponent: NotFound });

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
