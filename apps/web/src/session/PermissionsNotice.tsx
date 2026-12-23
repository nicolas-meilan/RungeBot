import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { TriangleAlert, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { loginPermissionsSchema } from '@runge-bot/contracts/channels';
import type { PanelChannel } from '@runge-bot/contracts/session';
import { apiRequest } from '../api/apiClient';
import { Button } from '../ui/Button';
import { cn } from '../ui/cn';
import { DeviceLoginDialog } from '../desktop/DeviceLoginDialog';
import { getDesktopBridge } from '../desktop/desktopBridge';
import { getLoginUrl, useLogout } from './session';

/** The accounts that lack permissions. They only change with a login, which loads the panel again: asked once per load. */
const useMissingPermissions = (channelId: string) => useQuery({
  queryKey: ['login-permissions', channelId],
  queryFn: () => apiRequest(`/api/channels/${channelId}/login-permissions`, loginPermissionsSchema),
  staleTime: Infinity,
}).data?.missing ?? [];

const Account = ({ title, text, children }: { title: string; text: string; children: ReactNode }) => (
  <section className="flex flex-col gap-3 rounded-xl border border-line-strong bg-raised p-4">
    <div className="flex flex-col gap-1">
      <h3 className="m-0 text-sm font-semibold break-words text-fg">{title}</h3>
      <p className="m-0 text-sm text-fg-muted">{text}</p>
    </div>
    <div>{children}</div>
  </section>
);

/**
 * A warning in the broadcaster's menu when their login, or their bot's, is older than a permission RungeBot asks for
 * today. It opens a modal that says which account it is and how to log it in again. Collapsed, only the icon shows.
 */
export const PermissionsNotice = ({ channel, collapsed, onAction }: {
  channel: PanelChannel;
  collapsed: boolean;
  /** Called before going to another page, as the drawer closes on a phone. */
  onAction: () => void;
}) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);
  const missing = useMissingPermissions(channel.id);
  const logout = useLogout();
  if (!missing.length) return null;

  const returnTo = `${window.location.pathname}${window.location.search}`;
  // In a browser, with a session the login does not go to Twitch, so it ends first (if that fails, the panel's own login
  // shows). The desktop app logs in with a code, whose session replaces this one.
  const logInAgain = () => {
    if (getDesktopBridge()) {
      setOpen(false);
      setLoggingIn(true);
      return;
    }
    logout.mutateAsync().then(() => window.location.assign(getLoginUrl(returnTo)), () => undefined);
  };

  return (
    <>
    {loggingIn && <DeviceLoginDialog target={{ kind: 'panel', returnTo }} onClose={() => setLoggingIn(false)} />}
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <button
          type="button"
          title={collapsed ? t('shell.permissions.notice') : undefined}
          className={cn(
            'flex w-full cursor-pointer items-center gap-2 rounded border-0 bg-transparent px-1 py-0 text-left text-xs text-fg-muted transition-colors hover:text-fg',
            collapsed && 'lg:justify-center',
          )}
        >
          {/* It takes the width of the connection's dot, below it, so both texts start at the same place. */}
          <TriangleAlert className="-mx-[3px] size-3.5 shrink-0 text-warn" aria-hidden />
          <span className={cn(collapsed && 'lg:sr-only')}>{t('shell.permissions.notice')}</span>
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col gap-4 overflow-y-auto rounded-2xl border border-line bg-surface p-6 shadow-pop outline-none">
          <Dialog.Close asChild>
            <Button variant="ghost" size="iconSm" className="absolute top-3 right-3" aria-label={t('common.close')} title={t('common.close')}>
              <X aria-hidden />
            </Button>
          </Dialog.Close>
          <div className="flex items-center gap-3 pr-8">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-warn-soft text-warn [&_svg]:size-[22px]" aria-hidden>
              <TriangleAlert />
            </span>
            <Dialog.Title className="m-0 text-lg font-semibold text-fg">{t('shell.permissions.title')}</Dialog.Title>
          </div>
          <Dialog.Description className="m-0 text-sm text-fg-muted">{t('shell.permissions.text')}</Dialog.Description>
          {missing.includes('broadcaster') && (
            <Account title={t('shell.permissions.broadcaster', { name: channel.name })} text={t('shell.permissions.broadcasterText')}>
              <Button variant="primary" onClick={logInAgain} disabled={logout.isPending}>{t('shell.permissions.broadcasterAction')}</Button>
            </Account>
          )}
          {missing.includes('bot') && (
            <Account title={t('shell.permissions.bot', { name: channel.bot ?? '' })} text={t('shell.permissions.botText')}>
              <Button variant="secondary" asChild>
                <Link to="/channels/$channelId/bot" params={{ channelId: channel.id }} onClick={() => { setOpen(false); onAction(); }}>
                  {t('shell.permissions.botAction')}
                </Link>
              </Button>
            </Account>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
    </>
  );
};
