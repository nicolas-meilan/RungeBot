import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { panelEventSchema, type PanelEvent } from '@twitch-bot/contracts/events';
import { channelKey, channelResourceKey } from '../api/keys';
import { SESSION_KEY } from '../api/queryClient';

export type Connection = 'connecting' | 'open' | 'closed';

/** A command the bot ran in a channel (chat, event, or another command), as the feed shows it. */
export interface Activity {
  id: number;
  channelId: number;
  command: string | null;
  source: 'chat' | 'event' | 'command';
  response: string;
  at: Date;
}

export const MAX_ACTIVITY = 50;
const FIRST_RETRY_MS = 1_000;
const MAX_RETRY_MS = 30_000;
/** The server closes with this code when the session ended. */
const POLICY_VIOLATION = 1008;

interface PanelEvents {
  connection: Connection;
  /** Newest first, at most MAX_ACTIVITY, of every channel of the session. */
  activity: Activity[];
}

const PanelEventsContext = createContext<PanelEvents>({ connection: 'closed', activity: [] });

export const getEventsUrl = (location: Location = window.location): string => (
  `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/events`
);

const parseEvent = (data: unknown): PanelEvent | undefined => {
  if (typeof data !== 'string') return undefined;
  try {
    const parsed = panelEventSchema.safeParse(JSON.parse(data));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
};

/**
 * The one WebSocket of the tab to /api/events: changes reload their queries, status changes update
 * the status, and executed commands feed the activity. It reconnects with a growing delay and, after
 * reconnecting, reloads every channel (it may have missed changes).
 */
export const PanelEventsProvider = ({ children }: { children: ReactNode }) => {
  const queryClient = useQueryClient();
  const [connection, setConnection] = useState<Connection>('connecting');
  const [activity, setActivity] = useState<Activity[]>([]);

  useEffect(() => {
    let socket: WebSocket | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let delay = FIRST_RETRY_MS;
    let stopped = false;
    let opened = false;
    let nextId = 0;

    const handle = (event: PanelEvent) => {
      switch (event.type) {
      case 'channel.changed':
        void queryClient.invalidateQueries({
          queryKey: event.resource === 'import' ? channelKey(event.channelId) : channelResourceKey(event.channelId, event.resource),
        });
        break;
      case 'channel.status':
        queryClient.setQueryData(channelResourceKey(event.channelId, 'status'), event.status);
        break;
      case 'command.executed': {
        const item: Activity = {
          id: nextId++, channelId: event.channelId, command: event.command, source: event.source, response: event.response, at: new Date(),
        };
        setActivity((previous) => [item, ...previous].slice(0, MAX_ACTIVITY));
        break;
      }
      }
    };

    const connect = () => {
      socket = new WebSocket(getEventsUrl());
      socket.onopen = () => {
        if (opened) void queryClient.invalidateQueries({ queryKey: ['channels'] });
        opened = true;
        delay = FIRST_RETRY_MS;
        setConnection('open');
      };
      socket.onmessage = (message: MessageEvent) => {
        const event = parseEvent(message.data);
        if (event) handle(event);
      };
      socket.onclose = (close: CloseEvent) => {
        if (stopped) return;
        setConnection('closed');
        if (close.code === POLICY_VIOLATION) void queryClient.invalidateQueries({ queryKey: SESSION_KEY });
        retry = setTimeout(() => {
          setConnection('connecting');
          connect();
        }, delay);
        delay = Math.min(delay * 2, MAX_RETRY_MS);
      };
    };

    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      socket?.close();
    };
  }, [queryClient]);

  const value = useMemo(() => ({ connection, activity }), [connection, activity]);
  return <PanelEventsContext.Provider value={value}>{children}</PanelEventsContext.Provider>;
};

export const usePanelEvents = (): PanelEvents => useContext(PanelEventsContext);
