import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { BookOpen, ChevronUp, ExternalLink, Info, LogOut, Unplug } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Session } from '@runge-bot/contracts/session';
import { useOpenPanelDialog } from '../about/PanelDialogs';
import { DocsLink } from '../docs/DocsLink';
import { cn } from '../ui/cn';
import { Avatar } from '../ui/layout';
import { DisconnectDialog } from './DisconnectDialog';
import { LogoutDialog } from './LogoutButton';

const itemClass = 'flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-fg outline-none select-none data-[highlighted]:bg-active [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-fg-muted';

const Item = ({ icon, onSelect, danger = false, children }: { icon: ReactNode; onSelect: () => void; danger?: boolean; children: ReactNode }) => (
  <DropdownMenu.Item className={cn(itemClass, danger && 'text-error [&_svg]:text-error')} onSelect={onSelect}>
    {icon}
    {children}
  </DropdownMenu.Item>
);

/**
 * The account at the bottom of the menu: it opens the documentation, About, logging out, and disconnecting the account (each one asks
 * first). Collapsed, only the avatar shows and the menu opens to its side.
 */
export const AccountMenu = ({ user, collapsed, onAction }: {
  user: Session['user'];
  collapsed: boolean;
  /** Called before an action, as the drawer closes on a phone. */
  onAction: () => void;
}) => {
  const { t } = useTranslation();
  const openDialog = useOpenPanelDialog();
  const [dialog, setDialog] = useState<'logout' | 'disconnect' | null>(null);
  // A chosen action opens a dialog, which takes the focus: the menu must not give it back to its button then.
  const opensDialog = useRef(false);
  const choose = (next: 'about' | 'logout' | 'disconnect') => {
    opensDialog.current = true;
    onAction();
    if (next === 'about') openDialog('about');
    else setDialog(next);
  };

  return (
    <>
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            className={cn(
              'flex w-full cursor-pointer items-center gap-3 rounded-xl border border-line bg-surface p-2.5 text-left text-fg transition-colors hover:border-line-strong hover:bg-raised data-[state=open]:border-line-strong data-[state=open]:bg-raised',
              collapsed && 'lg:justify-center lg:p-1.5',
            )}
            aria-label={t('shell.accountMenu', { name: user.username })}
            title={collapsed ? user.username : undefined}
          >
            <Avatar name={user.username} />
            <span className={cn('flex min-w-0 flex-1 flex-col leading-tight', collapsed && 'lg:hidden')}>
              <span className="truncate text-sm font-semibold">{user.username}</span>
              <span className="truncate text-xs text-fg-muted">Twitch: {user.login}</span>
            </span>
            <ChevronUp className={cn('size-4 shrink-0 text-fg-muted', collapsed && 'lg:hidden')} aria-hidden />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            side={collapsed ? 'right' : 'top'}
            align={collapsed ? 'end' : 'start'}
            sideOffset={8}
            onCloseAutoFocus={(event) => {
              if (opensDialog.current) event.preventDefault();
              opensDialog.current = false;
            }}
            className="z-50 flex w-[var(--radix-dropdown-menu-trigger-width)] min-w-56 flex-col gap-0.5 rounded-xl border border-line-strong bg-raised p-1.5 shadow-pop"
          >
            <DropdownMenu.Item asChild>
              <DocsLink className={cn(itemClass, 'no-underline')} href="/docs" onClick={onAction}>
                <BookOpen aria-hidden />
                {t('docs.open')}
                <ExternalLink className="ml-auto" aria-hidden />
              </DocsLink>
            </DropdownMenu.Item>
            <Item icon={<Info aria-hidden />} onSelect={() => choose('about')}>{t('shell.about')}</Item>
            <Item icon={<LogOut aria-hidden />} onSelect={() => choose('logout')}>{t('shell.logOut')}</Item>
            <DropdownMenu.Separator className="mx-1.5 my-1 h-px bg-line-strong" />
            <Item icon={<Unplug aria-hidden />} onSelect={() => choose('disconnect')} danger>{t('shell.disconnect.action')}</Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <LogoutDialog open={dialog === 'logout'} onOpenChange={(open) => setDialog(open ? 'logout' : null)} />
      <DisconnectDialog open={dialog === 'disconnect'} onOpenChange={(open) => setDialog(open ? 'disconnect' : null)} />
    </>
  );
};
