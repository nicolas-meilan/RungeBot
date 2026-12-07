import type { PanelEvent } from '@runge-bot/contracts/events';
import logger from '@runge-bot/core/utils/logger';

type WithDatabaseChannelId<Event> = Event extends { channelId: string }
  ? Omit<Event, 'channelId'> & { channelId: number }
  : never;

/** Internal events use the database key. The WebSocket gateway replaces it with the public UUID. */
export type InternalPanelEvent = WithDatabaseChannelId<PanelEvent>;
export type PanelEventListener = (event: InternalPanelEvent) => void;

/**
 * Live events for the panels: what the API changed, the bot's channel status, and the commands
 * that ran. In memory while the API and the bot share a process; with separate processes it goes
 * through Postgres LISTEN/NOTIFY or Redis (F3).
 */
export class EventBus {
  private readonly listeners = new Set<PanelEventListener>();

  publish(event: InternalPanelEvent): void {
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
