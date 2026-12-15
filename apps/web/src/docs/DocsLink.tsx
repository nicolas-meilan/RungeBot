import { Link } from '@tanstack/react-router';
import type { ComponentProps, ReactNode } from 'react';
import { getDesktopBridge } from '../desktop/desktopBridge';

/** A link to the app's documentation: keep it in the current SPA window on desktop. */
export const DocsLink = ({ href, className, children, onClick, title, 'aria-label': ariaLabel }: {
  href: string;
  className?: string;
  children: ReactNode;
  onClick?: ComponentProps<'a'>['onClick'];
  title?: string;
  'aria-label'?: string;
}) => getDesktopBridge()
  ? <Link to={href as never} className={className} onClick={onClick} title={title} aria-label={ariaLabel}>{children}</Link>
  : <a href={href} className={className} target="_blank" rel="noreferrer" onClick={onClick} title={title} aria-label={ariaLabel}>{children}</a>;
