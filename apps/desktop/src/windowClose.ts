/**
 * What closing the main window does:
 * - `close`: the app is already quitting (Quit, an update) or has no tray to stay in; the window just closes.
 * - `background`: "Keep running when closed" (on by default) keeps the bot running in the tray.
 * - `quit`: with it off, closing the window quits RungeBot, as Quit in the tray does.
 * - `confirm`: the panel has unsaved changes; it asks first, and closes again (without them) if the person leaves.
 *   Quitting (Quit, an update) never asks.
 */
export type WindowCloseAction = 'close' | 'background' | 'quit' | 'confirm';

export const decideWindowClose = ({ quitting, hasTray, keepRunning, unsavedChanges = false }: {
  quitting: boolean;
  hasTray: boolean;
  keepRunning: boolean;
  unsavedChanges?: boolean;
}): WindowCloseAction => {
  if (quitting) return 'close';
  if (unsavedChanges) return 'confirm';
  if (!keepRunning) return 'quit';
  return hasTray ? 'background' : 'close';
};
