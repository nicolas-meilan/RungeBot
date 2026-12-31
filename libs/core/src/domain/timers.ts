/** An action that runs every N minutes while the stream is live. */
export type ChatTimer = {
  name: string;
  intervalMinutes: number;
  /** Chat messages of the last minutes it needs to speak; 0 speaks always. */
  minChatLines: number;
  action: string;
  description: string;
};

/** A user-facing error about timers: its message is sent to the chat. */
export class ChatTimerError extends Error {}
