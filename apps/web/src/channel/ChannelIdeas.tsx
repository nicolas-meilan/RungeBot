import { ChevronLeft, ChevronRight, Plus, Sparkles } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { overlaySchema } from '@runge-bot/contracts/channels';
import type { PanelChannel } from '@runge-bot/contracts/session';
import { currentLanguage, type Language } from '../i18n';
import { twitchPreset } from '../content/commands/twitchPresets';
import { BrowserSource } from '../content/overlay/BrowserSource';
import { channelPath, useChannelQuery } from '../content/resources';
import { useResultToast } from '../content/resultToast';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { useToast } from '../ui/Toast';
import { trackPanelEvent } from '../telemetry/telemetryClient';
import { ideaKey, orderedIdeas, useChannelIdeas, type Idea } from './ideas';

const TONES = { command: 'accent', event: 'ok', alert: 'warn' } as const;

/** The name and the line of an idea: a command's in `language` (the one it is created in), the others in the panel's. */
export const useIdeaText = () => {
  const { t } = useTranslation();
  return (idea: Idea, language: Language = currentLanguage()): { title: string; description: string } => {
    if (idea.kind === 'command') {
      const { command } = twitchPreset(language, idea.id);
      return { title: `!${command.aliases[0]}`, description: command.description ?? '' };
    }
    if (idea.kind === 'event') return { title: t(`eventPresets.${idea.id}.title`), description: t(`eventPresets.${idea.id}.description`) };
    return { title: t(`ideas.alerts.${idea.id}.title`), description: t(`ideas.alerts.${idea.id}.description`) };
  };
};

/** Where to paste the overlay in OBS, once the first alert is added from here: without it, alerts never show. */
const ObsHint = ({ channelId }: { channelId: string }) => {
  const { t } = useTranslation();
  const id = useId();
  const overlay = useChannelQuery(channelId, 'overlay', channelPath(channelId, 'overlay'), overlaySchema);
  return (
    <div role="note" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-line bg-bg/50 px-4 py-3">
      <div className="min-w-0 flex-[1_1_16rem]">
        <p className="m-0 text-sm font-semibold text-fg">{t('ideas.obsTitle')}</p>
        <p className="m-0 text-sm text-fg-muted">{t('ideas.obsText')}</p>
      </div>
      <BrowserSource id={id} channelId={channelId} url={overlay.data?.url} pending={overlay.isPending} onOpenChange={() => undefined} />
    </div>
  );
};

/**
 * What the channel could add with a click and does not have: commands, what the bot says for an event, and
 * alerts (the broadcaster's). In a row that scrolls sideways; what is added leaves it. Gone when nothing is left.
 */
export const ChannelIdeas = ({ channel }: { channel: PanelChannel }) => {
  const { t } = useTranslation();
  const { failed } = useResultToast();
  const textOf = useIdeaText();
  const ideas = useChannelIdeas(channel.id, channel.access === 'broadcaster');
  const track = useRef<HTMLUListElement>(null);
  const [adding, setAdding] = useState<string>();
  const [showObs, setShowObs] = useState(false);
  const [order] = useState(() => orderedIdeas(`${channel.id}:${new Date().toDateString()}`));
  const { showToast } = useToast();

  if (!ideas.loaded) return null;
  const visible = order.filter(ideas.available);
  if (!visible.length && !showObs) return null;

  const scroll = (direction: 1 | -1) => {
    const list = track.current;
    if (list) list.scrollBy({ left: direction * list.clientWidth * 0.8, behavior: 'smooth' });
  };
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
      <CardHeader
        id="ideas-title"
        title={t('ideas.title')}
        description={t('ideas.description')}
        icon={<Sparkles aria-hidden />}
        actions={visible.length > 1 && (
          <div className="flex gap-1.5">
            <Button variant="secondary" size="iconSm" aria-label={t('ideas.previous')} onClick={() => scroll(-1)}><ChevronLeft aria-hidden /></Button>
            <Button variant="secondary" size="iconSm" aria-label={t('ideas.next')} onClick={() => scroll(1)}><ChevronRight aria-hidden /></Button>
          </div>
        )}
      />
      {showObs && <ObsHint channelId={channel.id} />}
      {visible.length > 0 && (
        <ul ref={track} aria-labelledby="ideas-title" className="m-0 flex list-none snap-x snap-mandatory gap-3 overflow-x-auto p-0 pb-1 [scrollbar-width:thin]">
          {visible.map((idea) => {
            const key = ideaKey(idea);
            const { title, description } = textOf(idea);
            return (
              <li key={key} className="flex w-60 shrink-0 snap-start flex-col gap-2 rounded-xl border border-line bg-raised p-4">
                <Badge tone={TONES[idea.kind]} className="self-start">{t(`ideas.kinds.${idea.kind}`)}</Badge>
                <h3 className="m-0 text-sm font-semibold break-words text-fg">{title}</h3>
                <p className="m-0 flex-1 text-xs leading-relaxed text-fg-muted">{description}</p>
                <Button
                  variant="secondary" size="sm" aria-label={`${t('ideas.add')}: ${title}`}
                  disabled={adding !== undefined} onClick={() => void add(idea)}
                >
                  <Plus aria-hidden />
                  {adding === key ? t('ideas.adding') : t('ideas.add')}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
};
