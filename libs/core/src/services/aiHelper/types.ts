/*
 * The panel's AI helper: a conversation with the broadcaster that sets up their channel. The contracts
 * (libs/contracts/src/aiHelper.ts) describe the same shapes for the panel.
 */

export type AiHelperKind = 'command' | 'reaction' | 'event' | 'timer' | 'list' | 'alert';

/** Something of the channel the helper saved or removed; the panel links to it. */
export interface AiHelperItem {
  kind: AiHelperKind;
  /** An alias without !, the first phrase of a reaction, an event key or reward title, or a name. */
  name: string;
  /** What the event, or the trigger of the alert, is. */
  source?: 'command' | 'eventsub' | 'powerup';
}

export interface AiHelperResult extends AiHelperItem {
  action: 'created' | 'updated' | 'removed';
}

/** A change that waits for the person: only they can accept it, in the panel. */
export interface AiHelperConfirmation extends AiHelperItem {
  id: string;
  change: 'create' | 'replace' | 'remove';
  /** What would be saved: the response, the action, or the request. */
  detail?: string;
  /** What is saved with it, because it uses it. */
  also?: AiHelperItem[];
  /** A ready-made command the panel offered, not one the model wrote. */
  readyMade?: boolean;
  status: 'pending' | 'accepted' | 'cancelled';
}

/** What the panel already has for a Twitch event (aiHelperReadyMadeSchema in the contracts). */
export interface AiHelperReadyMade {
  event: string;
  /** What the bot says. */
  action?: string;
  /** What the overlay shows. */
  alert?: { elements: unknown[]; cooldownSeconds?: number; queued?: boolean };
}

/** Why an answer is missing or cut; the panel says it in its language. */
export type AiHelperErrorCode = 'context' | 'rate-limit' | 'key' | 'url' | 'timeout' | 'unavailable' | 'incomplete' | 'not-saved';

export interface AiHelperMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  results: AiHelperResult[];
  confirmations: AiHelperConfirmation[];
  /** The page of the panel where what they asked for is done; the panel links to it. */
  page?: 'giveaways';
  error?: AiHelperErrorCode;
}

/** A request the helper cannot take (off, busy, or a confirmation that is gone): its message is for the person. */
export class AiHelperRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AiHelperRequestError';
  }
}
