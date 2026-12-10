import { DESKTOP_BRIDGE_KEY, type DesktopBridge } from '@runge-bot/contracts/desktop';

/**
 * The desktop app's bridge (window.rungeDesktop), or undefined in a browser. Everything that uses it is an extra:
 * the panel works the same without it.
 */
export const getDesktopBridge = (): DesktopBridge | undefined => {
  const bridge = (window as unknown as Record<string, unknown>)[DESKTOP_BRIDGE_KEY];
  return typeof bridge === 'object' && bridge !== null ? bridge as DesktopBridge : undefined;
};
