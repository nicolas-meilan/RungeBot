import { Link } from '@tanstack/react-router';
import { MessageCircle, SquareTerminal } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../ui/cn';

/** A phrase as something said in the chat (a bubble with quotes), so it never looks like a command. */
export const PhraseBubble = ({ className, children }: { className?: string; children: string }) => (
  <span className={cn('inline-block max-w-full rounded-2xl rounded-bl-sm border border-chat/30 bg-chat-soft px-2.5 py-0.5 text-[13px] leading-5 font-medium [overflow-wrap:anywhere] text-chat', className)}>
    “{children}”
  </span>
);

const Side = ({ icon, title, example, children }: { icon: ReactNode; title: string; example: ReactNode; children: ReactNode }) => (
  <div className="flex min-w-0 flex-col items-start gap-2 rounded-xl border border-line bg-bg/50 p-3.5">
    <h3 className="m-0 flex items-center gap-2 text-[13px] font-semibold text-fg [&_svg]:size-4">{icon}{title}</h3>
    {example}
    <p className="m-0 text-[13px] leading-relaxed text-fg-muted">{children}</p>
  </div>
);

/** What a reaction is, next to what a command is: they are easy to mix up. */
export const ReactionOrCommand = ({ channelId }: { channelId: string }) => {
  const { t } = useTranslation();
  return (
    <aside aria-label={t('reactions.compare.title')} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Side
          icon={<MessageCircle className="text-chat" aria-hidden />}
          title={t('reactions.compare.reaction')}
          example={<PhraseBubble>{t('reactions.compare.reactionExample')}</PhraseBubble>}
        >
          {t('reactions.compare.reactionText')}
        </Side>
        <Side
          icon={<SquareTerminal className="text-accent" aria-hidden />}
          title={t('reactions.compare.command')}
          example={<code className="rounded-md bg-accent-soft px-2 py-0.5 font-mono text-[13px] leading-5 text-accent">{t('reactions.compare.commandExample')}</code>}
        >
          {t('reactions.compare.commandText')}
        </Side>
      </div>
      <p className="m-0 text-[13px] text-fg-muted">
        {t('reactions.compare.question')}{' '}
        <Link className="font-medium text-accent no-underline hover:underline" to="/channels/$channelId/commands/new" params={{ channelId }}>
          {t('reactions.compare.createCommand')}
        </Link>
      </p>
    </aside>
  );
};
