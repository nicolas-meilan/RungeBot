import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import {
  ArrowDownUp, BookOpen, Bot, Clock, ExternalLink, House, Info, KeyRound, ListChecks, Menu, MonitorPlay, Plus, Settings, SquareTerminal, X, Zap,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { PanelChannel, Session } from '@runge-bot/contracts/session';
import { useOpenPanelDialog } from '../about/PanelDialogs';
import { UpdateNotice } from '../desktop/UpdateNotice';
import { usePanelEvents, type Connection } from '../events/panelEvents';
import { LanguageSelect } from '../i18n/LanguageSelect';
import { LogoutButton } from '../session/LogoutButton';
import { ownChannel } from '../setup/setup';
import { Backdrop } from '../ui/AuthLayout';
import { Button } from '../ui/Button';
import { cn } from '../ui/cn';
import { Avatar } from '../ui/layout';
import { LOGO_URL } from '../ui/logo';
import { Select } from '../ui/Select';
import { sectionsFor, type SectionPath } from './sections';

const SECTION_ICONS: Record<SectionPath, LucideIcon> = {
  '': House,
  '/bot': Bot,
  '/commands': SquareTerminal,
  '/events': Zap,
  '/timers': Clock,
  '/lists': ListChecks,
  '/variables': KeyRound,
  '/settings': Settings,
  '/overlay': MonitorPlay,
  '/data': ArrowDownUp,
};

const CONNECTION_KEYS = {
  connecting: 'shell.connection.connecting',
  open: 'shell.connection.open',
  closed: 'shell.connection.closed',
} as const satisfies Record<Connection, string>;

const navItemClass = cn(
  'group relative flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium text-fg-muted no-underline transition-colors',
  'hover:bg-raised hover:text-fg [&_svg]:size-[18px] [&_svg]:shrink-0',
);
const activeNavItemClass = cn(
  navItemClass,
  'bg-active text-fg hover:bg-active',
  "before:absolute before:inset-y-2 before:-left-3 before:w-1 before:rounded-r-full before:bg-accent before:content-['']",
);

const Brand = ({ className }: { className?: string }) => (
  <div className={cn('flex items-center gap-2', className)}>
    <img className="-my-1 size-16 shrink-0 object-contain drop-shadow-[0_6px_18px_rgba(145,70,255,0.4)]" src={LOGO_URL} alt="" />
    <span className="text-[22px] font-bold tracking-tight text-fg">RungeBot</span>
  </div>
);

const ConnectionStatus = ({ connection }: { connection: Connection }) => {
  const { t } = useTranslation();
  return (
    <span role="status" className="flex items-center gap-2 px-1 text-xs text-fg-muted">
      <span
        className={cn(
          'size-2 shrink-0 rounded-full',
          connection === 'open' ? 'bg-ok-dot shadow-[0_0_0_3px] shadow-ok-dot/20' : 'animate-pulse bg-warn',
        )}
        aria-hidden
      />
      {t(CONNECTION_KEYS[connection])}
    </span>
  );
};

/**
 * The frame of the panel: the menu (channel picker, the sections the person can use there, the
 * language, and the account) and the page. It fills the window at any size; only the page scrolls.
 * Below 1024px of width the menu becomes a drawer.
 */
export const Shell = ({ session, channel, children }: { session: Session; channel?: PanelChannel; children: ReactNode }) => {
  const pathname = useLocation({ select: (location) => location.pathname });
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { connection } = usePanelEvents();
  const openDialog = useOpenPanelDialog();
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);

  // Escape closes the open drawer.
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-bg">
      {menuOpen && (
        <button
          type="button"
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm lg:hidden"
          aria-label={t('shell.closeMenu')}
          onClick={closeMenu}
        />
      )}
      <nav
        id="panel-menu"
        aria-label={t('shell.menu')}
        className={cn(
          'z-40 flex w-72 shrink-0 flex-col gap-6 overflow-y-auto border-r border-line bg-nav px-4 pt-5 pb-4',
          'max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:shadow-pop max-lg:transition-[transform,visibility] max-lg:duration-200',
          menuOpen ? 'max-lg:visible max-lg:translate-x-0' : 'max-lg:invisible max-lg:-translate-x-full',
          'lg:w-64',
        )}
      >
        <div className="flex items-center justify-between">
          <Brand className="px-1" />
          <Button variant="ghost" size="icon" className="lg:hidden" aria-label={t('shell.closeMenu')} onClick={closeMenu}>
            <X aria-hidden />
          </Button>
        </div>
        {session.channels.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <label className="px-1 text-[11px] font-semibold tracking-wider text-fg-muted uppercase" htmlFor="channel-picker">
              {t('shell.channel')}
            </label>
            <Select
              id="channel-picker"
              className="bg-surface"
              value={channel ? String(channel.id) : undefined}
              placeholder={t('shell.pickChannel')}
              onValueChange={(channelId) => {
                closeMenu();
                void navigate({ to: '/channels/$channelId', params: { channelId } });
              }}
              options={session.channels.map((option) => ({
                value: String(option.id),
                label: <>{option.name}{option.access === 'moderator' && <span className="text-fg-muted"> ({t('shell.moderator')})</span>}</>,
              }))}
            />
          </div>
        )}
        <div className="flex flex-col gap-1">
          {!ownChannel(session) && (
            <Link
              to="/setup"
              className={navItemClass}
              activeProps={{ className: activeNavItemClass, 'aria-current': 'page' }}
              onClick={closeMenu}
            >
              <Plus aria-hidden />
              {t('shell.addChannel')}
            </Link>
          )}
          {channel && (
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {sectionsFor(channel.access).map((section) => {
                const Icon = SECTION_ICONS[section.path];
                return (
                  <li key={section.path}>
                    <Link
                      to={`/channels/$channelId${section.path}`}
                      params={{ channelId: String(channel.id) }}
                      className={navItemClass}
                      activeProps={{ className: activeNavItemClass, 'aria-current': 'page' }}
                      activeOptions={{ exact: section.path === '' }}
                      onClick={closeMenu}
                    >
                      <Icon aria-hidden />
                      {t(section.labelKey)}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
          <a
            className={cn(navItemClass, 'mt-3 border border-accent/30 bg-accent-soft text-accent hover:bg-accent-soft hover:text-accent')}
            href="/docs"
            target="_blank"
            rel="noreferrer"
            onClick={closeMenu}
          >
            <BookOpen aria-hidden />
            {t('docs.open')}
            <ExternalLink className="ml-auto size-3.5!" aria-hidden />
          </a>
        </div>
        <div className="mt-auto flex flex-col gap-3 border-t border-line pt-4">
          <UpdateNotice />
          <ConnectionStatus connection={connection} />
          <LanguageSelect />
          <div className="flex items-center gap-3 rounded-xl bg-surface p-2.5">
            <Avatar name={session.user.username} />
            <div className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="truncate text-sm font-semibold text-fg">{session.user.username}</span>
              <span className="truncate text-xs text-fg-muted">Twitch: {session.user.login}</span>
            </div>
            <LogoutButton iconOnly />
          </div>
          <button
            type="button"
            className="mt-2 flex w-fit cursor-pointer items-center gap-2 border-0 bg-transparent px-1 pt-2 text-xs text-fg-muted hover:text-fg"
            onClick={() => { closeMenu(); openDialog('about'); }}
          >
            <Info className="size-3.5" aria-hidden />
            {t('shell.about')}
          </button>
        </div>
      </nav>
      <div className="relative flex min-w-0 flex-1 flex-col">
        <Backdrop />
        <header className="relative z-10 flex h-16 shrink-0 items-center gap-3 border-b border-line bg-nav/90 px-4 backdrop-blur lg:hidden">
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('shell.openMenu')}
            aria-controls="panel-menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
          >
            <Menu aria-hidden />
          </Button>
          <img className="size-11 object-contain" src={LOGO_URL} alt="" />
          <span className="text-xl font-bold tracking-tight">RungeBot</span>
          <Button asChild variant="ghost" size="icon" className="ml-auto text-accent">
            <a href="/docs" target="_blank" rel="noreferrer" aria-label={t('docs.open')} title={t('docs.open')}><BookOpen aria-hidden /></a>
          </Button>
        </header>
        <main className={`relative min-h-0 flex-1 ${pathname.endsWith('/overlay') ? 'overflow-hidden' : 'overflow-y-auto'}`}>
          <div className={`mx-auto w-full ${pathname.endsWith('/overlay') ? 'flex h-full min-h-0 max-w-none flex-col px-3 py-4 sm:px-4 lg:px-5 lg:py-6' : 'max-w-[1400px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9'}`}>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
};
