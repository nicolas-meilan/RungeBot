import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { commandSchema } from '@runge-bot/contracts/channels';
import { Input } from '../../ui/form';
import { explainError } from '../../ui/messages';
import { useToast } from '../../ui/Toast';
import { channelPath, useChannelWrite } from '../resources';

/** The number of a command's {COUNTER}, which can be corrected or started again. It saves on leaving the field. */
export const CommandCounter = ({ channelId, alias, counter }: { channelId: string; alias: string; counter: number }) => {
  const { t } = useTranslation();
  const id = useId();
  const { showToast } = useToast();
  const save = useChannelWrite(channelId, 'commands', commandSchema);
  // Null while nobody types: it follows the stored number.
  const [typed, setTyped] = useState<string | null>(null);

  const commit = () => {
    setTyped(null);
    const next = Number(typed);
    if (typed === null || typed === '' || !Number.isInteger(next) || next < 0 || next === counter) return;
    save.mutate(
      { path: channelPath(channelId, 'commands', alias, 'counter'), method: 'PUT', body: { counter: next } },
      { onError: (error) => showToast({ tone: 'error', title: explainError(error) }) },
    );
  };

  return (
    <span className="inline-flex items-center gap-2 text-xs text-fg-muted">
      <label htmlFor={id}>{t('templateAssist.counter')}</label>
      <Input
        id={id} type="number" min={0} className="h-8 w-24"
        value={typed ?? String(counter)}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={commit}
        // Enter keeps the number; it does not save the command.
        onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); } }}
      />
    </span>
  );
};
