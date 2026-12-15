import { Link } from '@tanstack/react-router';
import type { ComponentProps, ReactNode } from 'react';
import { getDesktopBridge } from '../desktop/desktopBridge';

export const DESKTOP_PANEL_HISTORY_INDEX = 'rungebot:docs-panel-history-index';

/** A link to the app's documentation: keep it in the current SPA window on desktop. */
export const DocsLink = ({ href, className, children, onClick, title, 'aria-label': ariaLabel }: {
  href: string;
  className?: string;
  children: ReactNode;
  onClick?: ComponentProps<'a'>['onClick'];
  title?: string;
  'aria-label'?: string;
}) => getDesktopBridge()
  ? <Link to={href as never} className={className} onClick={(event) => {
      // Keep the panel entry that preceded the guide, so its header can return past any guide pages.
      if (!window.location.pathname.startsWith('/docs')) {
        const index = window.history.state?.__TSR_index;
        if (typeof index === 'number') window.sessionStorage.setItem(DESKTOP_PANEL_HISTORY_INDEX, String(index));
      }
      onClick?.(event);
    }} title={title} aria-label={ariaLabel}>{children}</Link>
  : <a href={href} className={className} target="_blank" rel="noreferrer" onClick={onClick} title={title} aria-label={ariaLabel}>{children}</a>;
