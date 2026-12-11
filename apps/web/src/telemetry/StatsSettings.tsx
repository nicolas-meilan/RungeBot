import { ShieldCheck } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Card, CardHeader } from '../ui/Card';
import { ErrorMessage } from '../ui/messages';
import { Switch } from '../ui/Switch';
import { useSession, useSetShareStats } from '../session/session';

/** The account's switch for the anonymous statistics of its channel and its use of the panel. Only with a session. */
export const AccountStatsSwitch = () => {
  const { t } = useTranslation();
  const id = useId();
  const session = useSession();
  const save = useSetShareStats();
  const user = session.data?.user;
  if (!user) return null;
  return (
    <div className="flex flex-col gap-3">
      <Switch
        id={`${id}-share-stats`}
        checked={user.shareStats}
        disabled={save.isPending}
        onCheckedChange={(checked) => save.mutate(checked)}
        label={t('privacy.shareLabel')}
        hint={t('privacy.shareHint')}
      />
      <ErrorMessage error={save.error} />
    </div>
  );
};

/** Settings' privacy card: the account's statistics switch. */
export const PrivacySettings = () => {
  const { t } = useTranslation();
  return (
    <Card aria-labelledby="privacy-title">
      <CardHeader id="privacy-title" title={t('privacy.title')} icon={<ShieldCheck aria-hidden />} description={t('privacy.description')} />
      <AccountStatsSwitch />
    </Card>
  );
};
