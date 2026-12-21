import type { MessageBoxOptions } from 'electron';
import { healthSchema } from '@runge-bot/contracts/session';
import type { DesktopMessages } from './messages';

/** What uses the server's port: another RungeBot (another installation, or yarn start), or some other program. */
export type PortHolder = { kind: 'rungebot'; version: string } | { kind: 'other' };

/** What the user chose in the dialog. */
export type PortInUseChoice = 'open-panel' | 'retry' | 'quit';

const REQUEST_TIMEOUT_MS = 3_000;
const PANEL_TITLE = /<title>RungeBot<\/title>/i;

/**
 * Asks the program that listens on the port who it is: a RungeBot of any version answers /health and serves the panel.
 * Never rejects: whatever does not answer like that is another program.
 */
export const identifyPortHolder = async (port: number, request: typeof fetch = fetch): Promise<PortHolder> => {
  const get = (path: string) => request(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  try {
    const health = healthSchema.safeParse(await (await get('/health')).json());
    if (health.success && PANEL_TITLE.test(await (await get('/')).text())) return { kind: 'rungebot', version: health.data.version };
  } catch {
    // Not HTTP, no answer in time, or not JSON.
  }
  return { kind: 'other' };
};

/** The dialog for a taken port, and what each of its buttons means (closing it quits). */
export const portInUseDialog = (
  holder: PortHolder,
  port: number,
  texts: DesktopMessages['portInUse'],
): { options: MessageBoxOptions; choices: PortInUseChoice[] } => {
  const isRungeBot = holder.kind === 'rungebot';
  const choices: PortInUseChoice[] = isRungeBot ? ['open-panel', 'retry', 'quit'] : ['retry', 'quit'];
  const labels: Record<PortInUseChoice, string> = { 'open-panel': texts.openPanel, retry: texts.retry, quit: texts.quit };
  return {
    choices,
    options: {
      type: isRungeBot ? 'warning' : 'error',
      title: 'RungeBot',
      message: isRungeBot ? texts.rungeBotTitle : texts.otherTitle,
      detail: isRungeBot ? texts.rungeBot(holder.version) : texts.other(port),
      buttons: choices.map((choice) => labels[choice]),
      defaultId: 0,
      cancelId: choices.indexOf('quit'),
      noLink: true,
    },
  };
};
