/** Someone of the chat in one stream: how much they wrote and how many songs they asked for. */
export interface StreamViewer {
  twitchId: string;
  name: string;
  messages: number;
  songs: number;
}

export interface StreamWinner {
  prize: string;
  name: string;
  people: number;
}

/** What is kept of a channel's last stream (only the last one). */
export interface StoredStream {
  startedAt: number;
  /** Null while it goes on. */
  endedAt: number | null;
  viewers: StreamViewer[];
}

/** A finished stream, as the panel shows it. */
export interface StreamSummary {
  startedAt: number;
  endedAt: number;
  /** Who wrote the most, three at most. */
  chatters: Array<{ name: string; messages: number }>;
  winners: StreamWinner[];
  /** Who asked for the most songs. */
  requester: { name: string; songs: number } | null;
}
