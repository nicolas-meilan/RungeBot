import { ExternalLink, MonitorCog } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { DesktopBridge } from '@runge-bot/contracts/desktop';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { Switch } from '../ui/Switch';
import { getDesktopBridge } from './desktopBridge';

/** A switch of the app, read from and saved through the bridge. */
const BridgeSwitch = ({ id, read, write, fallback, label, hint }: {
  id: string;
  read: () => Promise<boolean>;
  write: (enabled: boolean) => Promise<boolean>;
  /** Shown while the value loads. */
  fallback: boolean;
  label: ReactNode;
  hint: string;
}) => {
  const [value, setValue] = useState<boolean | undefined>(undefined);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    void read().then((enabled) => { if (active) setValue(enabled); });
    return () => { active = false; };
  }, [read]);

  const change = (enabled: boolean) => {
    setSaving(true);
    void write(enabled)
      .then(setValue)
      .finally(() => setSaving(false));
  };

  return (
    <Switch
      id={id}
      checked={value ?? fallback}
      disabled={value === undefined || saving}
      onCheckedChange={change}
      label={label}
      hint={hint}
    />
  );
};

/** The Microsoft Store app: only Windows' startup settings turn its startup task on and off. */
const StartupSettingsRow = ({ bridge }: { bridge: DesktopBridge }) => {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span id="start-with-system-label" className="text-sm font-medium text-fg">{t('settings.startWithSystem.label')}</span>
        <span id="start-with-system-hint" className="text-xs leading-relaxed text-fg-muted">{t('settings.startWithSystem.settingsHint')}</span>
      </div>
      <Button
        size="sm"
        aria-describedby="start-with-system-hint"
        onClick={() => { void bridge.openStartupSettings(); }}
      >
        {t('settings.startWithSystem.openSettings')}
        <ExternalLink aria-hidden />
      </Button>
    </div>
  );
};

const DesktopSettingsCard = ({ bridge }: { bridge: DesktopBridge }) => {
  const { t } = useTranslation();
  return (
    <Card aria-labelledby="desktop-title" className="xl:col-span-2">
      <CardHeader id="desktop-title" title={t('settings.desktopTitle')} icon={<MonitorCog aria-hidden />} description={t('settings.desktopDescription')} />
      {bridge.startWithSystem === 'settings' ? <StartupSettingsRow bridge={bridge} /> : (
        <BridgeSwitch
          id="start-with-system"
          read={bridge.getStartWithSystem}
          write={bridge.setStartWithSystem}
          fallback={false}
          label={t('settings.startWithSystem.label')}
          hint={t('settings.startWithSystem.hint')}
        />
      )}
      <BridgeSwitch
        id="keep-running-on-close"
        read={bridge.getKeepRunningOnClose}
        write={bridge.setKeepRunningOnClose}
        fallback
        label={t('settings.keepRunningOnClose.label')}
        hint={t('settings.keepRunningOnClose.hint')}
      />
    </Card>
  );
};

/** Options of the desktop app (not of the channel). Only in the app: a browser has no bridge. */
export const DesktopSettings = () => {
  const bridge = getDesktopBridge();
  return bridge ? <DesktopSettingsCard bridge={bridge} /> : null;
};

/** The installation's statistics switch (the bot restarts to apply it). Only in the app: a browser has no bridge. */
export const InstallationTelemetrySwitch = () => {
  const { t } = useTranslation();
  const bridge = getDesktopBridge();
  if (!bridge) return null;
  return (
    <BridgeSwitch
      id="installation-telemetry"
      read={bridge.getTelemetry}
      write={bridge.setTelemetry}
      fallback
      label={(
        <span className="inline-flex flex-wrap items-center gap-2">
          {t('settings.installationTelemetry.label')}
          <span className="rounded-full border border-line-strong px-2 text-[11px] font-normal text-fg-soft" aria-hidden>{t('settings.installationTelemetry.badge')}</span>
        </span>
      )}
      hint={t('settings.installationTelemetry.hint')}
    />
  );
};
