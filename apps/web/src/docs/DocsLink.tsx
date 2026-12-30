import { Link } from '@tanstack/react-router';
import { forwardRef, type ComponentPropsWithoutRef } from 'react';
import { getDesktopBridge } from '../desktop/desktopBridge';

export const DESKTOP_PANEL_HISTORY_INDEX = 'rungebot:docs-panel-history-index';

/** A link to the app's documentation: keep it in the current SPA window on desktop. Passes the rest (and the ref) on, so it can be a menu item. */
export const DocsLink = forwardRef<HTMLAnchorElement, ComponentPropsWithoutRef<'a'> & { href: string }>(({ href, children, onClick, ...props }, ref) => getDesktopBridge()
  ? <Link {...props} ref={ref} to={href as never} onClick={(event) => {
      // Keep the panel entry that preceded the guide, so its header can return past any guide pages.
      if (!window.location.pathname.startsWith('/docs')) {
        const index = window.history.state?.__TSR_index;
        if (typeof index === 'number') window.sessionStorage.setItem(DESKTOP_PANEL_HISTORY_INDEX, String(index));
      }
      onClick?.(event);
    }}>{children}</Link>
  : <a {...props} ref={ref} href={href} target="_blank" rel="noreferrer" onClick={onClick}>{children}</a>);
DocsLink.displayName = 'DocsLink';
