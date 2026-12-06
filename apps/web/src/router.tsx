import { createRootRoute, createRoute, createRouter, Link, Navigate, Outlet, type RouterHistory } from '@tanstack/react-router';
import type { Session } from '@twitch-bot/contracts/session';
import { ChannelHome } from './channel/ChannelHome';
import { CurrentChannelContext } from './channel/currentChannel';
import { PanelEventsProvider } from './events/panelEvents';
import { Shell } from './layout/Shell';
import { LoginPage } from './session/LoginPage';
import { useSession } from './session/session';
import { UsernamePage } from './session/UsernamePage';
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

/** The first channel of the session, or how to add one. */
const Home = () => {
  const session = useLoggedInSession();
  const [first] = session.channels;
  if (first) return <Navigate to="/channels/$channelId" params={{ channelId: String(first.id) }} replace />;
  return (
    <Shell session={session}>
      <section className={`${ui.card} ${ui.narrow}`} aria-labelledby="no-channels-title">
        <h1 id="no-channels-title" className={ui.cardTitle}>No channels yet</h1>
        <p className={ui.muted}>
          Your account does not manage any channel. To add yours, run <code>yarn channel:add &lt;your Twitch login&gt; &lt;bot login&gt;</code> on
          the computer where the bot runs. If you moderate a channel, its broadcaster can let moderators in.
        </p>
      </section>
    </Shell>
  );
};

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
const channelRoute = createRoute({ getParentRoute: () => rootRoute, path: '/channels/$channelId', component: ChannelLayout });
const channelHomeRoute = createRoute({ getParentRoute: () => channelRoute, path: '/', component: ChannelHome });
const routeTree = rootRoute.addChildren([homeRoute, channelRoute.addChildren([channelHomeRoute])]);

export const createAppRouter = (history?: RouterHistory) => createRouter({ routeTree, history, defaultNotFoundComponent: NotFound });

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
