/**
 * What closing the main window does:
 * - `close`: the app is already quitting (Quit, an update) or has no tray to stay in; the window just closes.
 * - `background`: "Keep running when closed" (on by default) keeps the bot running in the tray.
 * - `quit`: with it off, closing the window quits RungeBot, as Quit in the tray does.
 */
export type WindowCloseAction = 'close' | 'background' | 'quit';

export const decideWindowClose = ({ quitting, hasTray, keepRunning }: {
  quitting: boolean;
  hasTray: boolean;
  keepRunning: boolean;
}): WindowCloseAction => {
  if (quitting) return 'close';
  if (!keepRunning) return 'quit';
  return hasTray ? 'background' : 'close';
};
