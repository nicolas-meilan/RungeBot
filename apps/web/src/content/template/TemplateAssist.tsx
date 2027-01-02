import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { MessageSquare, Plus, TriangleAlert } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { templatePreviewSchema, type PreviewTemplate, type TemplatePreview } from '@runge-bot/contracts/channels';
import { apiRequest } from '../../api/apiClient';
import { channelResourceKey } from '../../api/keys';
import type { TemplateTarget } from '../../docs/templateTarget';
import { Button } from '../../ui/Button';
import { channelPath } from '../resources';

/** One thing to put in the text: the button says it in words, the text gets the real variable. */
type PieceKey = 'user' | 'mentioned' | 'random' | 'counter' | 'rest' | 'raidChannel' | 'raidViewers' | 'raidLink' | 'bits' | 'gifts' | 'months'
  | 'message' | 'tier' | 'title' | 'category' | 'reward' | 'rewardText';
type Piece = { key: PieceKey; insert: string };

const fixed = (key: PieceKey, insert: string): Piece => ({ key, insert });

const USER = fixed('user', '{USER.displayName}');
const RANDOM = fixed('random', '{random=(,)}');

const COMMAND_PIECES: Piece[] = [USER, fixed('mentioned', '{MENTIONED_USER}'), RANDOM, fixed('counter', '{COUNTER}')];

/** What each event is usually asked about; a channel point reward is any key that is not here. */
const EVENT_PIECES: Record<string, Piece[]> = {
  onfollow: [USER, RANDOM],
  onsub: [USER, fixed('tier', '{DATA.tier}'), RANDOM],
  onresub: [USER, fixed('months', '{DATA.cumulative_months}'), fixed('message', '{DATA.message.text}'), fixed('tier', '{DATA.tier}'), RANDOM],
  ongift: [USER, fixed('gifts', '{DATA.total}'), fixed('tier', '{DATA.tier}'), RANDOM],
  onbits: [USER, fixed('bits', '{DATA.bits}'), fixed('message', '{DATA.message}'), RANDOM],
  onraid: [
    fixed('raidChannel', '{DATA.from_broadcaster_user_name}'),
    fixed('raidViewers', '{DATA.viewers}'),
    fixed('title', '{DATA.title}'),
    fixed('category', '{DATA.category_name}'),
    fixed('raidLink', 'https://twitch.tv/{DATA.from_broadcaster_user_login}'),
    RANDOM,
  ],
  onchannelupdate: [fixed('title', '{DATA.title}'), fixed('category', '{DATA.category_name}'), RANDOM],
  onstreamonline: [fixed('title', '{DATA.title}'), fixed('category', '{DATA.category_name}'), fixed('raidLink', 'https://twitch.tv/{DATA.broadcaster_user_login}'), RANDOM],
  onstreamoffline: [RANDOM],
};

const REWARD_PIECES: Piece[] = [USER, fixed('reward', '{DATA.reward.title}'), fixed('rewardText', '{DATA.user_input}'), RANDOM];

const piecesFor = (kind: PreviewTemplate['kind'], eventKey = ''): Piece[] => {
  if (kind === 'command') return COMMAND_PIECES;
  if (kind === 'reaction') return [USER, fixed('rest', '{VALUE}'), RANDOM];
  return EVENT_PIECES[eventKey] ?? REWARD_PIECES;
};

/** The value once it stops changing. */
const useSettled = <T,>(value: T, milliseconds = 350): T => {
  const [settled, setSettled] = useState(value);
  const key = JSON.stringify(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), milliseconds);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, milliseconds]);
  return settled;
};

const usePreview = (channelId: string, input: PreviewTemplate) => {
  const settled = useSettled(input);
  return useQuery({
    // A change of the commands or their counters shows here too.
    queryKey: [...channelResourceKey(channelId, 'commands'), 'preview', settled],
    queryFn: () => apiRequest(channelPath(channelId, 'templates', 'preview'), templatePreviewSchema, { method: 'POST', body: settled, silent: true }),
    enabled: settled.text.trim() !== '',
    placeholderData: keepPreviousData,
    retry: false,
  });
};

/** The problems whose name is a variable, shown as it is written. */
const VARIABLE_PROBLEMS = new Set(['unknownVariable', 'onlyInCommands', 'noEventField']);

const Line = ({ result, input, onFix }: { result?: TemplatePreview; input: PreviewTemplate; onFix: (text: string) => void }) => {
  const { t } = useTranslation();
  if (!input.text.trim()) return <span className="text-fg-muted">{t('templateAssist.empty')}</span>;
  if (result?.problem) {
    return (
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-warn">
        <span className="inline-flex min-w-0 items-start gap-2">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="min-w-0 [overflow-wrap:anywhere]">{t(`templateAssist.problems.${result.problem.code}`, { name: VARIABLE_PROBLEMS.has(result.problem.code) ? `{${result.problem.name}}` : result.problem.name })}</span>
        </span>
        {result.fix !== null && <Button size="sm" onClick={() => onFix(result.fix!)}>{t('templateAssist.fix')}</Button>}
      </span>
    );
  }
  if (input.hasRequest) return <span className="text-fg-muted">{t('templateAssist.fromRequest')}</span>;
  if (!result?.preview) return <span className="text-fg-muted">{result ? t('templateAssist.noPreview') : '…'}</span>;
  return (
    <span className="min-w-0 [overflow-wrap:anywhere] whitespace-pre-wrap text-fg">
      <strong className="mr-1.5 font-semibold text-accent">RungeBot:</strong>{result.preview}
    </span>
  );
};

/**
 * Under a text with variables: buttons that write the common ones, and how the bot would say it, or what is
 * wrong with it. The line keeps its place, so nothing moves while writing.
 */
export const TemplateAssist = ({ channelId, input, target, onFix, aside, inDiscord = false, ...data }: {
  channelId: string;
  input: PreviewTemplate;
  target: TemplateTarget;
  onFix: (text: string) => void;
  /** At the end of the line: the counter of a command. */
  aside?: ReactNode;
  /** The text is what Discord gets, not the chat. */
  inDiscord?: boolean;
  'data-first-create'?: string;
}) => {
  const { t } = useTranslation();
  const { data: result } = usePreview(channelId, input);
  return (
    <div className="flex flex-col gap-2">
      {/* One line always: where it does not fit, it slides sideways. */}
      <div className="flex gap-1.5 overflow-x-auto pb-px" {...data}>
        {piecesFor(input.kind, input.eventKey).map(({ key, insert }) => (
          <Button key={key} size="sm" className="shrink-0 px-2.5" onClick={() => { target.insert(insert); target.focus(); }}>
            <Plus aria-hidden />{t(`templateAssist.pieces.${key}`)}
          </Button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line bg-bg/50 px-3 py-2.5 text-[13px]">
        <span className="inline-flex items-center gap-1.5 text-xs text-fg-muted"><MessageSquare className="size-3.5" aria-hidden />{t(inDiscord ? 'templateAssist.inDiscord' : 'templateAssist.inChat')}</span>
        <div className="min-w-0 flex-1 leading-6" aria-live="polite"><Line result={result} input={input} onFix={onFix} /></div>
        {aside}
      </div>
    </div>
  );
};
