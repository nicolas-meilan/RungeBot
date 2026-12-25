import { Link } from '@tanstack/react-router';
import type { MouseEventHandler, ReactNode } from 'react';

/** Where a toast or a message of the AI helper can take the person: an item of the channel. */
export type LinkTarget =
  | { to: '/channels/$channelId/commands/$alias'; params: { channelId: string; alias: string }; hash?: string }
  | { to: '/channels/$channelId/events/$sourceType/$eventKey'; params: { channelId: string; sourceType: string; eventKey: string }; hash?: string }
  | { to: '/channels/$channelId/lists/$name'; params: { channelId: string; name: string }; hash?: string }
  | { to: '/channels/$channelId/timers/$name'; params: { channelId: string; name: string }; hash?: string }
  | { to: '/channels/$channelId/reactions/$reactionId'; params: { channelId: string; reactionId: string }; hash?: string }
  /** The reactions a search finds: whoever links to one may only know its phrase. */
  | { to: '/channels/$channelId/reactions'; params: { channelId: string }; search: { search: string }; hash?: string }
  | { to: '/channels/$channelId/giveaways'; params: { channelId: string }; hash?: string }
  /** The overlay editor with a trigger selected: `command:<alias>`, `eventsub:<event>`, or `powerup:<reward>`. */
  | { to: '/channels/$channelId/overlay'; params: { channelId: string }; search: { trigger: string }; hash?: string };

export const TargetLink = ({ target, className, onClick, children }: {
  target: LinkTarget;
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
  case '/channels/$channelId/reactions/$reactionId':
    return <Link to={target.to} params={target.params} hash={target.hash} className={className} onClick={onClick}>{children}</Link>;
  case '/channels/$channelId/giveaways':
    return <Link to={target.to} params={target.params} hash={target.hash} className={className} onClick={onClick}>{children}</Link>;
  case '/channels/$channelId/reactions':
    return <Link to={target.to} params={target.params} search={target.search} hash={target.hash} className={className} onClick={onClick}>{children}</Link>;
  case '/channels/$channelId/overlay':
    return <Link to={target.to} params={target.params} search={target.search} hash={target.hash} className={className} onClick={onClick}>{children}</Link>;
  }
};
