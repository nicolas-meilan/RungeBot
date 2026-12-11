import { MonitorCog } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DesktopBridge } from '@runge-bot/contracts/desktop';
import { Card, CardHeader } from '../ui/Card';
import { Switch } from '../ui/Switch';
import { getDesktopBridge } from './desktopBridge';

const DesktopSettingsCard = ({ bridge }: { bridge: DesktopBridge }) => {
  const { t } = useTranslation();
  const [startWithSystem, setStartWithSystem] = useState<boolean | undefined>(undefined);
  const [telemetry, setTelemetry] = useState<boolean | undefined>(undefined);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    void bridge.getStartWithSystem().then((enabled) => { if (active) setStartWithSystem(enabled); });
    void bridge.getTelemetry().then((enabled) => { if (active) setTelemetry(enabled); });
    return () => { active = false; };
  }, [bridge]);

  /** The bot restarts with the new value: the panel reloads when it is back. */
  const changeTelemetry = (enabled: boolean) => {
    setSaving(true);
    void bridge.setTelemetry(enabled)
      .then(setTelemetry)
      .finally(() => setSaving(false));
  };

  const change = (enabled: boolean) => {
    setSaving(true);
    void bridge.setStartWithSystem(enabled)
      .then(setStartWithSystem)
      .finally(() => setSaving(false));
  };

  return (
    <Card aria-labelledby="desktop-title" className="xl:col-span-2">
      <CardHeader id="desktop-title" title={t('settings.desktopTitle')} icon={<MonitorCog aria-hidden />} description={t('settings.desktopDescription')} />
      <Switch
        id="start-with-system"
        checked={startWithSystem ?? false}
        disabled={startWithSystem === undefined || saving}
        onCheckedChange={change}
        label={t('settings.startWithSystem.label')}
        hint={t('settings.startWithSystem.hint')}
      />
      <Switch
        id="installation-telemetry"
        checked={telemetry ?? true}
        disabled={telemetry === undefined || saving}
        onCheckedChange={changeTelemetry}
        label={t('settings.installationTelemetry.label')}
        hint={t('settings.installationTelemetry.hint')}
      />
    </Card>
  );
};

/** Options of the desktop app (not of the channel). Only in the app: a browser has no bridge. */
export const DesktopSettings = () => {
  const bridge = getDesktopBridge();
  return bridge ? <DesktopSettingsCard bridge={bridge} /> : null;
};
