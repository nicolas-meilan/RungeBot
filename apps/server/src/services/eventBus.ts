import type { PanelEvent } from '@twitch-bot/contracts/events';
import logger from '@twitch-bot/core/utils/logger';

export type PanelEventListener = (event: PanelEvent) => void;

/**
 * Live events for the panels: what the API changed, the bot's channel status, and the commands
 * that ran. In memory while the API and the bot share a process; with separate processes it goes
 * through Postgres LISTEN/NOTIFY or Redis (F3).
 */
export class EventBus {
  private readonly listeners = new Set<PanelEventListener>();

  publish(event: PanelEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        logger.error('A panel event listener failed:', error);
      }
    }
  }

  /** Returns the function that unsubscribes. */
  subscribe(listener: PanelEventListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
