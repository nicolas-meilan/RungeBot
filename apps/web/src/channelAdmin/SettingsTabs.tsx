import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useCurrentChannel } from '../channel/currentChannel';

const TABS = [
  { to: '/channels/$channelId/settings', labelKey: 'settings.general' },
  { to: '/channels/$channelId/discord', labelKey: 'settings.discord' },
  { to: '/channels/$channelId/variables', labelKey: 'sections.variables' },
  { to: '/channels/$channelId/data', labelKey: 'sections.data' },
] as const;

const tabClass = 'shrink-0 border-b-2 pb-2.5 text-sm font-semibold no-underline transition-colors';

/** The pages of Settings: each keeps its own address. */
export const SettingsTabs = () => {
  const { t } = useTranslation();
  const channel = useCurrentChannel();
  return (
    <nav aria-label={t('settings.title')} className="mb-5 flex gap-6 overflow-x-auto border-b border-line">
      {TABS.map((tab) => (
        <Link
          key={tab.to}
          to={tab.to}
          params={{ channelId: String(channel.id) }}
          className={tabClass}
          activeProps={{ className: 'border-accent text-accent', 'aria-current': 'page' }}
          inactiveProps={{ className: 'border-transparent text-fg-muted hover:text-fg' }}
        >
          {t(tab.labelKey)}
        </Link>
      ))}
    </nav>
  );
};
