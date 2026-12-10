import * as RadixToast from '@radix-ui/react-toast';
import { Link } from '@tanstack/react-router';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type MouseEventHandler, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, buttonVariants } from './Button';
import { cn } from './cn';

export const TOAST_DURATION_MS = 3_000;

export type ToastTarget =
  | { to: '/channels/$channelId/commands/$alias'; params: { channelId: string; alias: string }; hash?: string }
  | { to: '/channels/$channelId/events/$sourceType/$eventKey'; params: { channelId: string; sourceType: string; eventKey: string }; hash?: string }
  | { to: '/channels/$channelId/lists/$name'; params: { channelId: string; name: string }; hash?: string }
  | { to: '/channels/$channelId/timers/$name'; params: { channelId: string; name: string }; hash?: string };

export interface ToastAction {
  label: string;
  target: ToastTarget;
}

export interface ToastInput {
  tone: 'success' | 'error';
  title: string;
  description?: string;
  target?: ToastTarget;
  action?: ToastAction;
}

interface ToastItem extends ToastInput {
  id: string;
}

interface ToastContextValue {
  showToast: (toast: ToastInput) => void;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | undefined>(undefined);

const ToastLink = ({ target, className, onClick, children }: {
  target: ToastTarget;
  className?: string;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
  children: ReactNode;
}) => {
  switch (target.to) {
  case '/channels/$channelId/commands/$alias':
    return <Link to={target.to} params={target.params} hash={target.hash} className={className} onClick={onClick}>{children}</Link>;
  case '/channels/$channelId/events/$sourceType/$eventKey':
    return <Link to={target.to} params={target.params} hash={target.hash} className={className} onClick={onClick}>{children}</Link>;
  case '/channels/$channelId/lists/$name':
    return <Link to={target.to} params={target.params} hash={target.hash} className={className} onClick={onClick}>{children}</Link>;
  case '/channels/$channelId/timers/$name':
    return <Link to={target.to} params={target.params} hash={target.hash} className={className} onClick={onClick}>{children}</Link>;
  }
};

/**
 * Provides toast notifications backed by Radix Toast with a 3-second auto-dismiss timer.
 * Wrap the authenticated shell/outlet so toasts can navigate with TanStack Router links.
 */
export const ToastProvider = ({ children }: { children: ReactNode }) => {
  const { t } = useTranslation();
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(0);
  const visibleToasts = useRef<ToastItem[]>([]);

  const dismissToast = useCallback((id: string) => {
    visibleToasts.current = visibleToasts.current.filter((toast) => toast.id !== id);
    setToasts((previous) => previous.filter((toast) => toast.id !== id));
  }, []);

  const showToast = useCallback((toast: ToastInput) => {
    const duplicate = visibleToasts.current.some((visible) => (
      visible.tone === toast.tone
      && visible.title === toast.title
      && visible.description === toast.description
      && JSON.stringify(visible.target) === JSON.stringify(toast.target)
      && JSON.stringify(visible.action) === JSON.stringify(toast.action)
    ));
    if (duplicate) return;
    const item = { ...toast, id: `toast-${++nextId.current}` };
    visibleToasts.current = [...visibleToasts.current, item];
    setToasts((previous) => [...previous, item]);
  }, []);

  const value = useMemo(() => ({ showToast, dismissToast }), [showToast, dismissToast]);

  return (
    <ToastContext.Provider value={value}>
      <RadixToast.Provider duration={TOAST_DURATION_MS} swipeDirection="right" label={t('toast.notifications')}>
        {children}
        {toasts.map((toast) => {
          const isSuccess = toast.tone === 'success';
          const Icon = isSuccess ? CheckCircle2 : AlertCircle;
          const body = (
            <div className="flex min-w-0 items-center gap-3">
              <span
                className={cn(
                  'grid size-8 shrink-0 place-items-center rounded-lg shadow-sm',
                  isSuccess ? 'bg-emerald-500 text-emerald-950' : 'bg-red-500 text-white',
                )}
                aria-hidden
              >
                <Icon className="size-4.5 stroke-[2.25]" />
              </span>
              <div className="min-w-0 flex-1">
                <RadixToast.Title className="m-0 overflow-hidden text-sm font-semibold leading-snug text-white [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] [overflow-wrap:anywhere]">
                  {toast.title}
                </RadixToast.Title>
              </div>
            </div>
          );

          return (
            <RadixToast.Root
              key={toast.id}
              open
              duration={TOAST_DURATION_MS}
              data-tone={toast.tone}
              onOpenChange={(open) => { if (!open) dismissToast(toast.id); }}
              className={cn(
                'pointer-events-auto w-full max-w-full rounded-2xl border-2 px-4 py-3 backdrop-blur',
                'data-[state=open]:animate-[select-in_140ms_ease-out]',
                'data-[swipe=move]:translate-x-[var(--radix-toast-swipe-move-x)]',
                'data-[swipe=cancel]:translate-x-0 data-[swipe=cancel]:transition-transform',
                'data-[swipe=end]:translate-x-[var(--radix-toast-swipe-end-x)]',
                isSuccess
                  ? 'border-emerald-400/85 bg-emerald-950/95 shadow-[0_18px_44px_-10px_rgba(16,185,129,0.55),0_0_0_1px_rgba(52,211,153,0.25)]'
                  : 'border-red-400/85 bg-red-950/95 shadow-[0_18px_44px_-10px_rgba(239,68,68,0.55),0_0_0_1px_rgba(248,113,113,0.25)]',
              )}
            >
              <div className="flex min-w-0 items-center gap-3">
                {toast.target ? (
                  <ToastLink
                    target={toast.target}
                    onClick={() => dismissToast(toast.id)}
                    className="min-w-0 flex-1 overflow-hidden rounded-lg no-underline transition-opacity hover:opacity-90"
                  >
                    {body}
                  </ToastLink>
                ) : (
                  <div className="min-w-0 flex-1">{body}</div>
                )}
                <RadixToast.Close asChild>
                  <Button
                    variant="ghost"
                    size="iconSm"
                    className={cn(
                      'order-3 shrink-0',
                      isSuccess
                        ? 'text-emerald-200 hover:bg-emerald-800/70 hover:text-white'
                        : 'text-red-200 hover:bg-red-800/70 hover:text-white',
                    )}
                    aria-label={t('toast.close')}
                    title={t('toast.close')}
                  >
                    <X aria-hidden />
                  </Button>
                </RadixToast.Close>
                {toast.action && (
                  <div className="order-2 shrink-0">
                    <RadixToast.Action asChild altText={toast.action.label}>
                      <ToastLink
                        target={toast.action.target}
                        className={cn(
                          buttonVariants({ variant: 'secondary', size: 'sm' }),
                          'border-emerald-400/70 bg-emerald-500/20 text-emerald-50 hover:border-emerald-300 hover:bg-emerald-400 hover:text-emerald-950',
                        )}
                      >
                        {toast.action.label}
                      </ToastLink>
                    </RadixToast.Action>
                  </div>
                )}
              </div>
            </RadixToast.Root>
          );
        })}
        <ToastViewport />
      </RadixToast.Provider>
    </ToastContext.Provider>
  );
};

export const useToast = (): ToastContextValue => {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used within ToastProvider');
  return context;
};

export const ToastViewport = () => {
  const { t } = useTranslation();
  return (
    <RadixToast.Viewport
      label={t('toast.notifications')}
      className="pointer-events-none fixed bottom-4 left-1/2 z-[60] m-0 flex w-[calc(100%-2rem)] max-w-3xl -translate-x-1/2 list-none flex-col gap-2.5 p-0 outline-none sm:bottom-6"
    />
  );
};
