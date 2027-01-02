import {
  Bell, CalendarDays, ChevronLeft, ChevronRight, Clapperboard, Clock, Dices, Eye, Film, Gamepad2, Hand, Heart,
  Megaphone, MessageCircle, Moon, Plus, Send, Sparkles, Tag, Trophy, Type, Users, type LucideIcon,
} from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { overlaySchema } from '@runge-bot/contracts/channels';
import type { PanelChannel } from '@runge-bot/contracts/session';
import { currentLanguage, type Language } from '../i18n';
import { twitchPreset } from '../content/commands/twitchPresets';
import { BrowserSource } from '../content/overlay/BrowserSource';
import { channelPath, useChannelQuery } from '../content/resources';
import { useResultToast } from '../content/resultToast';
import { Button, buttonVariants } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { Skeleton } from '../ui/Skeleton';
import { cn } from '../ui/cn';
import { useToast } from '../ui/Toast';
import { trackPanelEvent } from '../telemetry/telemetryClient';
import { ideaKey, orderedIdeas, useChannelIdeas, type Idea } from './ideas';

/** The color of each kind of idea: its icon's chip and the glow on top of its tile. */
const COLORS: Record<Idea['kind'], { chip: string; glow: string }> = {
  command: { chip: 'bg-command/15 text-command', glow: 'from-command/16' },
  event: { chip: 'bg-ok-soft text-ok', glow: 'from-ok/16' },
  alert: { chip: 'bg-warn-soft text-warn', glow: 'from-warn/16' },
  reaction: { chip: 'bg-chat/15 text-chat', glow: 'from-chat/16' },
  discord: { chip: 'bg-sky-400/15 text-sky-400', glow: 'from-sky-400/16' },
};

const COMMAND_ICONS: Record<Extract<Idea, { kind: 'command' }>['id'], LucideIcon> = {
  followage: Heart, uptime: Clock, clip: Clapperboard, shoutout: Megaphone, title: Type, category: Tag, followers: Users,
  'account-age': CalendarDays, 'top-clip': Trophy, 'last-vod': Film, viewers: Eye, playing: Gamepad2, dice: Dices, lurk: Moon,
};
const KIND_ICONS = { event: MessageCircle, alert: Bell, reaction: Hand, discord: Send } as const;

const iconOf = (idea: Idea): LucideIcon => (idea.kind === 'command' ? COMMAND_ICONS[idea.id] : KIND_ICONS[idea.kind]);

/** How many ideas fit side by side in the window: 3, 2 or 1. */
const WIDTHS = ['(min-width: 64rem)', '(min-width: 40rem)'] as const;
const subscribeWidth = (listener: () => void) => {
  const queries = WIDTHS.map((width) => window.matchMedia(width));
  queries.forEach((query) => query.addEventListener('change', listener));
  return () => queries.forEach((query) => query.removeEventListener('change', listener));
};
const ideasPerPage = (): number => {
  if (window.matchMedia(WIDTHS[0]).matches) return 3;
  return window.matchMedia(WIDTHS[1]).matches ? 2 : 1;
};
const COLUMNS = ['grid-cols-1', 'grid-cols-2', 'grid-cols-3'] as const;

/** The name and the line of an idea: a command's in `language` (the one it is created in), the others in the panel's. */
export const useIdeaText = () => {
  const { t } = useTranslation();
  return (idea: Idea, language: Language = currentLanguage()): { title: string; description: string } => {
    if (idea.kind === 'command') {
      const { command } = twitchPreset(language, idea.id);
      return { title: `!${command.aliases[0]}`, description: command.description ?? '' };
    }
    if (idea.kind === 'event') return { title: t(`eventPresets.${idea.id}.title`), description: t(`eventPresets.${idea.id}.description`) };
    if (idea.kind === 'reaction') return { title: t('ideas.greeting.title'), description: t('ideas.greeting.description') };
    if (idea.kind === 'discord') return { title: t(`ideas.discord.${idea.id}.title`), description: t(`ideas.discord.${idea.id}.description`) };
    return { title: t(`ideas.alerts.${idea.id}.title`), description: t(`ideas.alerts.${idea.id}.description`) };
  };
};

/** Where to paste the overlay in OBS, once the first alert is added from here: without it, alerts never show. */
const ObsHint = ({ channelId }: { channelId: string }) => {
  const { t } = useTranslation();
  const overlay = useChannelQuery(channelId, 'overlay', channelPath(channelId, 'overlay'), overlaySchema);
  return (
    <div role="note" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-bg/50 px-4 py-3">
      <div className="min-w-0 flex-[1_1_16rem]">
        <p className="m-0 text-sm font-semibold text-fg">{t('ideas.obsTitle')}</p>
        <p className="m-0 text-sm text-fg-muted">{t('ideas.obsText')}</p>
      </div>
      <BrowserSource channelId={channelId} url={overlay.data?.url} pending={overlay.isPending} onOpenChange={() => undefined} />
    </div>
  );
};

/**
 * What the channel could add with a click and does not have: commands, what the bot says for an event, and
 * alerts (the broadcaster's). A few at a time, with an arrow on each side that goes around; what is added leaves
 * them and the next one takes its place. Gone when nothing is left.
 */
export const ChannelIdeas = ({ channel }: { channel: PanelChannel }) => {
  const { t } = useTranslation();
  const { failed } = useResultToast();
  const textOf = useIdeaText();
  const ideas = useChannelIdeas(channel.id, channel.access === 'broadcaster');
  const [first, setFirst] = useState(0);
  const perPage = useSyncExternalStore(subscribeWidth, ideasPerPage, () => 3);
  const [adding, setAdding] = useState<string>();
  const [showObs, setShowObs] = useState(false);
  const [order] = useState(() => orderedIdeas(`${channel.id}:${new Date().toDateString()}`));
  const { showToast } = useToast();

  if (!ideas.loaded) {
    // With a failed read there is nothing to offer; the home says nothing of it.
    if (ideas.error) return null;
    return (
      <Card>
        <CardHeader id="ideas-title" title={t('ideas.title')} description={t('ideas.description')} icon={<Sparkles aria-hidden />} />
        <div role="status" className={cn('grid gap-3', COLUMNS[perPage - 1])}>
          <span className="sr-only">{t('common.loading')}</span>
          {Array.from({ length: perPage }, (_, index) => (
            <div key={index} className="flex flex-col items-center gap-2 rounded-xl border border-line bg-raised p-4">
              <Skeleton className="size-12 rounded-full" />
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-2/3" />
              <Skeleton className="h-8 w-full" />
            </div>
          ))}
        </div>
      </Card>
    );
  }
  const visible = order.filter(ideas.available);
  if (!visible.length && !showObs) return null;

  const paged = visible.length > perPage;
  // Always a full page: it goes on with the first ones after the last.
  const shown = paged ? Array.from({ length: perPage }, (_, index) => visible[(first + index) % visible.length]!) : visible;
  const move = (direction: 1 | -1) => setFirst((current) => (
    ((current % visible.length) + direction * perPage + visible.length) % visible.length
  ));
  const arrow = (direction: 1 | -1) => (
    <Button
      variant="secondary" size="icon" className="self-center rounded-full"
      aria-label={t(direction < 0 ? 'ideas.previous' : 'ideas.next')} onClick={() => move(direction)}
    >
      {direction < 0 ? <ChevronLeft aria-hidden /> : <ChevronRight aria-hidden />}
    </Button>
  );
  const add = async (idea: Idea) => {
    const { title } = textOf(idea);
    const firstAlert = idea.kind === 'alert' && !ideas.hasAlerts;
    setAdding(ideaKey(idea));
    try {
      await ideas.add(idea, currentLanguage());
      showToast({ tone: 'success', title: t('ideas.added', { name: title }) });
      trackPanelEvent('home_idea_added', { kind: idea.kind, id: idea.id });
      if (firstAlert) setShowObs(true);
    } catch (error) {
      failed(error);
    } finally {
      setAdding(undefined);
    }
  };

  return (
    <Card aria-labelledby="ideas-title">
      <CardHeader id="ideas-title" title={t('ideas.title')} description={t('ideas.description')} icon={<Sparkles aria-hidden />} />
      {showObs && <ObsHint channelId={channel.id} />}
      {visible.length > 0 && (
        <div className="flex gap-2 sm:gap-3">
          {paged && arrow(-1)}
          <ul aria-labelledby="ideas-title" className={cn('m-0 grid min-w-0 flex-1 list-none gap-3 p-0', COLUMNS[perPage - 1])}>
            {shown.map((idea) => {
              const key = ideaKey(idea);
              const { title, description } = textOf(idea);
              const Icon = iconOf(idea);
              const { chip, glow } = COLORS[idea.kind];
              return (
                <li
                  key={key}
                  className={cn('flex min-w-0 flex-col items-center gap-2 rounded-xl border border-line bg-raised bg-linear-to-b to-transparent to-55% p-4 text-center transition-[translate,border-color] hover:-translate-y-0.5 hover:border-line-strong', glow)}
                >
                  <span className={cn('grid size-12 place-items-center rounded-full', chip)}><Icon className="size-6" aria-hidden /></span>
                  <h3 className="m-0 text-sm font-semibold break-words text-fg">{title}</h3>
                  <p className="m-0 flex-1 text-xs leading-relaxed text-fg-muted">
                    <strong className="font-semibold text-fg-soft">{t(`ideas.kinds.${idea.kind}`)}.</strong> {description}
                  </p>
                  {idea.kind === 'discord' && !ideas.discordConnected ? (
                    <Link className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }), 'w-full')} to="/channels/$channelId/discord" params={{ channelId: channel.id }}>
                      <Send aria-hidden />{t('ideas.connectDiscord')}
                    </Link>
                  ) : (
                    <Button
                      variant="secondary" size="sm" className="w-full" aria-label={`${t('ideas.add')}: ${title}`}
                      disabled={adding !== undefined} onClick={() => void add(idea)}
                    >
                      <Plus aria-hidden />
                      {adding === key ? t('ideas.adding') : t('ideas.add')}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          {paged && arrow(1)}
        </div>
      )}
    </Card>
  );
};
