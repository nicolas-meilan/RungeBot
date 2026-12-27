import { Link, useLocation, useNavigate } from '@tanstack/react-router';
import {
  ArrowDownUp, BookOpen, Bot, Brain, Clock, ExternalLink, House, KeyRound, ListChecks, Menu, MessageCircle, MonitorPlay, Music, PanelLeftClose, PanelLeftOpen, Plus, Settings,
  SquareTerminal, Swords, X, Zap,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { PanelChannel, Session } from '@runge-bot/contracts/session';
import { AiHelper } from '../aiHelper/AiHelper';
import { DesktopUpdateProvider, UpdateBadge } from '../desktop/UpdateNotice';
import { usePanelEvents, type Connection } from '../events/panelEvents';
import { LanguageSelect } from '../i18n/LanguageSelect';
import { AccountMenu } from '../session/AccountMenu';
import { PermissionsNotice } from '../session/PermissionsNotice';
import { ownChannel } from '../setup/setup';
import { Backdrop } from '../ui/AuthLayout';
import { Button } from '../ui/Button';
import { cn } from '../ui/cn';
import { ListenProvider } from '../content/music/ListenProvider';
import { PageHeaderSlot } from '../ui/layout';
import { LOGO_URL } from '../ui/logo';
import { Select } from '../ui/Select';
import { sectionsFor, type SectionPath } from './sections';
import { DocsLink } from '../docs/DocsLink';

const SECTION_ICONS: Record<SectionPath, LucideIcon> = {
  '': House,
  '/bot': Bot,
  '/commands': SquareTerminal,
  '/reactions': MessageCircle,
  '/events': Zap,
  '/timers': Clock,
  '/lists': ListChecks,
  '/variables': KeyRound,
  '/settings': Settings,
  '/ai': Brain,
  '/overlay': MonitorPlay,
  '/music': Music,
  '/giveaways': Swords,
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
  'bg-accent-soft text-accent shadow-sm hover:bg-accent-soft',
  "before:absolute before:inset-y-1.5 before:-left-3 before:w-1 before:rounded-r-full before:bg-accent before:content-['']",
);

/** Where this browser keeps whether the menu is collapsed (wide windows only). */
const MENU_COLLAPSED_KEY = 'runge-bot-menu-collapsed';

const readMenuCollapsed = (): boolean => {
  try {
    return localStorage.getItem(MENU_COLLAPSED_KEY) === 'true';
  } catch {
    return false;
  }
};

const storeMenuCollapsed = (collapsed: boolean) => {
  try {
    localStorage.setItem(MENU_COLLAPSED_KEY, String(collapsed));
  } catch {
    // Storage off (private mode): the choice lasts until the page closes.
  }
};

/** The overlay editor needs the width: there the menu starts collapsed, whatever the stored choice. */
const startsCollapsed = (pathname: string) => pathname.endsWith('/overlay');

/** The logo and the name; collapsed, only the logo. The logo carries the update badge when there is one. */
const Brand = ({ collapsed }: { collapsed: boolean }) => (
  <div className={cn('flex items-center gap-2 px-1', collapsed && 'lg:px-0')}>
    <UpdateBadge compact={collapsed}>
      <img className={cn('-my-1 size-16 shrink-0 object-contain drop-shadow-[0_6px_18px_rgba(145,70,255,0.4)]', collapsed && 'lg:my-0 lg:size-11')} src={LOGO_URL} alt="" />
    </UpdateBadge>
    <span className={cn('text-[22px] font-bold tracking-tight text-fg', collapsed && 'lg:hidden')}>RungeBot</span>
  </div>
);

const ConnectionStatus = ({ connection, collapsed }: { connection: Connection; collapsed: boolean }) => {
  const { t } = useTranslation();
  return (
    <span role="status" title={collapsed ? t(CONNECTION_KEYS[connection]) : undefined} className={cn('flex items-center gap-2 px-1 text-xs text-fg-muted', collapsed && 'lg:justify-center')}>
      <span
        className={cn(
          'size-2 shrink-0 rounded-full',
          connection === 'open' ? 'bg-ok-dot shadow-[0_0_0_3px] shadow-ok-dot/20' : 'animate-pulse bg-warn',
        )}
        aria-hidden
      />
      <span className={cn(collapsed && 'lg:sr-only')}>{t(CONNECTION_KEYS[connection])}</span>
    </span>
  );
};

/**
 * The frame of the panel: the menu (channel picker, the sections the person can use there, the
 * language, and the account) and the page. It fills the window at any size; only the page scrolls.
 * Below 1024px of width the menu becomes a drawer; wider, it can collapse to its icons (the choice is
 * kept in this browser, and the overlay editor starts collapsed).
 */
export const Shell = ({ session, channel, children }: { session: Session; channel?: PanelChannel; children: ReactNode }) => {
  const pathname = useLocation({ select: (location) => location.pathname });
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { connection } = usePanelEvents();
  const [menuOpen, setMenuOpen] = useState(false);
  const closeMenu = () => setMenuOpen(false);
  const [storedCollapsed, setStoredCollapsed] = useState(readMenuCollapsed);
  const [expandedHere, setExpandedHere] = useState(false);
  const collapsed = startsCollapsed(pathname) ? !expandedHere : storedCollapsed;
  const toggleCollapsed = () => {
    if (startsCollapsed(pathname)) {
      setExpandedHere(collapsed);
      return;
    }
    storeMenuCollapsed(!collapsed);
    setStoredCollapsed(!collapsed);
  };
  const [headerSlot, setHeaderSlot] = useState<HTMLDivElement | null>(null);
  /** The overlay editor uses the whole width and height; the other pages a centered column. */
  const wide = pathname.endsWith('/overlay');
  /** A channel's home is at least as tall as the window: its live activity takes the rest of it. */
  const fills = /^\/channels\/[^/]+\/?$/.test(pathname);
  const frameClass = wide ? 'max-w-none px-3 sm:px-4 lg:px-5' : 'max-w-[1400px] px-4 sm:px-6 lg:px-10';
  /** Only on wide windows: the drawer always shows everything. */
  const whenCollapsed = (className: string) => (collapsed ? className : undefined);
  const itemClass = cn(navItemClass, whenCollapsed('lg:justify-center lg:px-0'));
  const activeItemClass = cn(activeNavItemClass, whenCollapsed('lg:justify-center lg:px-0 lg:before:-left-2'));

  // Escape closes the open drawer.
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  return (
    <DesktopUpdateProvider>
      <ListenProvider channel={channel}>
        {/* The frame is clipped, not hidden: code that brings a field into view (a guide, the focus) also scrolls what is hidden, and nobody could scroll it back. */}
        <div className="relative flex h-dvh w-full overflow-clip bg-bg">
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
              'flex w-72 shrink-0 flex-col gap-6 overflow-y-auto border-r border-line bg-nav px-4 pt-5 pb-4',
              'max-lg:fixed max-lg:inset-y-0 max-lg:left-0 max-lg:z-40 max-lg:shadow-pop max-lg:transition-[transform,visibility] max-lg:duration-200',
              menuOpen ? 'max-lg:visible max-lg:translate-x-0' : 'max-lg:invisible max-lg:-translate-x-full',
              collapsed ? 'lg:w-16 lg:gap-4 lg:px-2' : 'lg:w-64',
            )}
          >
            <div className={cn('flex items-center justify-between', whenCollapsed('lg:flex-col lg:gap-2'))}>
              <Brand collapsed={collapsed} />
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label={t('shell.closeMenu')} onClick={closeMenu}>
                <X aria-hidden />
              </Button>
              <Button
                variant="ghost" size="icon" className="max-lg:hidden" aria-controls="panel-menu" aria-expanded={!collapsed}
                aria-label={t(collapsed ? 'shell.expandMenu' : 'shell.collapseMenu')} title={t(collapsed ? 'shell.expandMenu' : 'shell.collapseMenu')}
                onClick={toggleCollapsed}
              >
                {collapsed ? <PanelLeftOpen aria-hidden /> : <PanelLeftClose aria-hidden />}
              </Button>
            </div>
            {session.channels.length > 0 && (
              <div className={cn('flex flex-col gap-1.5', whenCollapsed('lg:hidden'))}>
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
                  className={itemClass}
                  activeProps={{ className: activeItemClass, 'aria-current': 'page' }}
                  title={collapsed ? t('shell.addChannel') : undefined}
                  onClick={closeMenu}
                >
                  <Plus aria-hidden />
                  <span className={cn(whenCollapsed('lg:sr-only'))}>{t('shell.addChannel')}</span>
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
                          className={itemClass}
                          activeProps={{ className: activeItemClass, 'aria-current': 'page' }}
                          activeOptions={{ exact: section.path === '' }}
                          title={collapsed ? t(section.labelKey) : undefined}
                          onClick={closeMenu}
                        >
                          <Icon
                            aria-hidden
                            className={cn(section.path === '/ai' && 'text-[#d79bff]')}
                          />
                          <span className={cn(
                            whenCollapsed('lg:sr-only'),
                            section.path === '/ai' && 'bg-gradient-to-r from-[#c6a0ff] to-[#f08adb] bg-clip-text font-semibold text-transparent',
                          )}>{t(section.labelKey)}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
              <DocsLink
                className={cn(itemClass, 'mt-3 border border-accent/30 bg-accent-soft text-accent hover:bg-accent-soft hover:text-accent')}
                href="/docs"
                title={collapsed ? t('docs.open') : undefined}
                onClick={closeMenu}
              >
                <BookOpen aria-hidden />
                <span className={cn(whenCollapsed('lg:sr-only'))}>{t('docs.open')}</span>
                <ExternalLink className={cn('ml-auto size-3.5!', whenCollapsed('lg:hidden'))} aria-hidden />
              </DocsLink>
            </div>
            <div className="mt-auto flex flex-col gap-3">
              {channel?.access === 'broadcaster' && <PermissionsNotice key={channel.id} channel={channel} collapsed={collapsed} onAction={closeMenu} />}
              <div className="flex flex-col gap-3 border-t border-line pt-4">
                <ConnectionStatus connection={connection} collapsed={collapsed} />
                <div className={cn('contents', whenCollapsed('lg:hidden'))}><LanguageSelect /></div>
                <AccountMenu user={session.user} collapsed={collapsed} onAction={closeMenu} />
              </div>
            </div>
          </nav>
          {/* With the AI helper's button, the page ends with room for it: scrolled to the end, it covers nothing. */}
          <div className="relative flex min-w-0 flex-1 flex-col has-[[data-ai-helper]]:[--helper-space:--spacing(16)]">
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
              <UpdateBadge><img className="size-11 object-contain" src={LOGO_URL} alt="" /></UpdateBadge>
              <span className="text-xl font-bold tracking-tight">RungeBot</span>
              <Button asChild variant="ghost" size="icon" className="ml-auto text-accent">
                <DocsLink href="/docs" aria-label={t('docs.open')} title={t('docs.open')}><BookOpen aria-hidden /></DocsLink>
              </Button>
            </header>
            {/*
              The page's header stays above the part that scrolls; a page without one starts at the top. The page fades out
              as it reaches the header: at rest the fade is as tall as the space above the content, so it covers nothing,
              and as the page scrolls (--scroll) it grows to half as tall again, so the content fades from further away.
            */}
            <main className="relative flex min-h-0 flex-1 flex-col overflow-clip">
              <div ref={setHeaderSlot} className={cn('mx-auto w-full shrink-0 empty:hidden [&>header]:mb-0', frameClass, wide ? 'pt-4 lg:pt-6' : 'pt-6 lg:pt-9')} />
              <div
                data-testid="page-scroll"
                onScroll={wide ? undefined : (event) => event.currentTarget.style.setProperty('--scroll', `${event.currentTarget.scrollTop}px`)}
                className={cn(
                  // Relative, so what is placed inside (the inputs of the switches) scrolls with it and does not make the frame taller.
                  'relative min-h-0 flex-1 overscroll-contain',
                  wide ? 'overflow-clip' : 'overflow-y-auto [mask-image:linear-gradient(to_bottom,transparent,black_min(calc(--spacing(6)_+_var(--scroll,0px)),--spacing(9)))] lg:[mask-image:linear-gradient(to_bottom,transparent,black_min(calc(--spacing(9)_+_var(--scroll,0px)),--spacing(13)))]',
                )}
              >
                <div className={cn('mx-auto w-full', frameClass, wide ? 'flex h-full min-h-0 flex-col pt-3 pb-4 lg:pb-6' : cn(fills && 'flex min-h-full flex-col', 'pt-6 pb-[calc(--spacing(6)+var(--helper-space,0px))] lg:pt-9 lg:pb-[calc(--spacing(9)+var(--helper-space,0px))]'))}>
                  <PageHeaderSlot.Provider value={headerSlot}>{children}</PageHeaderSlot.Provider>
                </div>
              </div>
            </main>
            {channel?.access === 'broadcaster' && <AiHelper key={channel.id} channelId={channel.id} />}
          </div>
        </div>
      </ListenProvider>
    </DesktopUpdateProvider>
  );
};
