/** Someone of the chat in one stream: how much they wrote and how many songs they asked for. */
export interface StreamViewer {
  twitchId: string;
  name: string;
  messages: number;
  songs: number;
}

export interface StreamRaider {
  twitchId: string;
  name: string;
  viewers: number;
}

export interface StreamWinner {
  twitchId: string | null;
  prize: string;
  name: string;
  people: number;
}

/** Something that happened in Twitch during a stream. */
export type StreamEvent = { type: 'follow' | 'sub' } | ({ type: 'raid' } & StreamRaider);

/** What is kept of a channel's current or last stream. */
export interface StoredStream {
  startedAt: number;
  /** What Twitch says for the latest connection of this stream. */
  twitchStartedAt: number;
  seenAt: number;
  /** Null while it goes on. */
  endedAt: number | null;
  followers: number;
  subs: number;
  raids: { count: number; top: StreamRaider } | null;
  viewers: StreamViewer[];
}

/** A finished stream, as the panel shows it: only what its image needs. */
export interface StreamSummary {
  startedAt: number;
  endedAt: number;
  messages: number;
  /** Who wrote. */
  people: number;
  followers: number;
  subs: number;
  /** Who wrote the most, three at most. */
  chatters: Array<{ twitchId: string; name: string; messages: number }>;
  /** The winner of the last giveaway. */
  winner: StreamWinner | null;
  giveaways: number;
  /** Who asked for the most songs. */
  requester: { twitchId: string; name: string; songs: number } | null;
  /** How many raids, and the biggest one. */
  raids: { count: number; top: StreamRaider } | null;
}
