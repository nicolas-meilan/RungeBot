import { Link } from '@tanstack/react-router';
import { ArrowRight, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useCurrentChannel } from '../../channel/currentChannel';
import { buttonVariants } from '../../ui/Button';

/** Why a music command cannot be turned on: a command of the channel has its name. With the way to rename it. */
export const NameTakenNotice = ({ name, title, children }: { name: string; title: string; children: string }) => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  return (
    <div role="note" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn/35 bg-warn-soft px-4 py-3 text-sm">
      <div className="flex min-w-0 flex-1 basis-64 items-start gap-2.5">
        <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-warn" />
        <div className="min-w-0">
          <p className="m-0 font-semibold text-fg">{title}</p>
          <p className="mt-0.5 mb-0 text-fg-soft">{children}</p>
        </div>
      </div>
      <Link className={buttonVariants({ variant: 'secondary', size: 'sm' })} to="/channels/$channelId/commands/$alias" params={{ channelId: String(channel.id), alias: name }}>
        {t('music.goToCommand', { name: `!${name}` })}<ArrowRight aria-hidden />
      </Link>
    </div>
  );
};
