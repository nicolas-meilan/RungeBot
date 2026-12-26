import tmi from 'tmi.js';
import logger from '@runge-bot/core/utils/logger';
import { delay } from '@runge-bot/core/utils/system';
import { ChatMessage, ChatPort } from '@runge-bot/core/domain/chat';
import type { AccessTokens, TwitchAccount } from '@runge-bot/core/domain/channel';
import { toChatMessage } from './chatMapper';
import { ReconnectionDelays } from './reconnectionDelays';

/** Rejects when the work takes longer than `ms`. */
const withTimeout = async <T>(work: Promise<T>, ms: number): Promise<T> => {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => reject(new Error('Twitch chat did not answer.')), ms);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
};

export type OnNewMessage = (message: ChatMessage) => void | Promise<void>;

/** On a cut connection Twitch may never answer the login. */
const CONNECTION_TIMEOUT_MS = 30_000;
const CLOSE_TIMEOUT_MS = 2_000;
const STATE_CHECK_MS = 10_000;

/**
 * The tmi.js connection of one bot account. It joins every channel registered with join() and
 * routes each message to the handler of its channel. Reconnections replace the client, never the
 * instance, so the chat port keeps working.
 */
export class ChatConnection {
  /** Always sends through the current client, so references kept by runtimes survive reconnections. */
  public readonly chat: ChatPort = {
    say: (channel, message) => this.say(channel, message),
  };

  private client?: tmi.Client;
  private reconnecting = false;
  private watcher?: ReturnType<typeof setInterval>;
  private readonly delays = new ReconnectionDelays();
  private stopped = false;
  private readonly handlers = new Map<string, OnNewMessage>();

  public constructor(
    private readonly bot: TwitchAccount,
    private readonly accessTokens: AccessTokens,
  ) {}

  /**
   * Routes the messages of a channel (login without '#') to its handler. Before connect() the
   * channel is joined when the connection opens; once connected, it is joined right away.
   */
  public join(channel: string, onNewMessage: OnNewMessage): void {
    const name = channel.toLowerCase();
    this.handlers.set(name, onNewMessage);
    void this.client?.join(name).catch((error: unknown) => {
      logger.error(`Could not join the chat of ${name}:`, error);
    });
  }

  /** Leaves a channel: its messages are no longer routed. */
  public part(channel: string): void {
    const name = channel.toLowerCase();
    if (!this.handlers.delete(name)) return;
    void this.client?.part(name).catch((error: unknown) => {
      logger.error(`Could not leave the chat of ${name}:`, error);
    });
  }

  /** How many channels the connection is joined to. */
  public get channelCount(): number {
    return this.handlers.size;
  }

  /** Connects to every joined channel. If it fails, it returns and keeps trying in the background until it works. */
  public async connect(): Promise<void> {
    this.stopped = false;
    if (!(await this.tryConnect())) void this.retryConnection();
  }

  /** Disconnects for good: no more reconnections or messages. */
  public async stop(): Promise<void> {
    this.stopped = true;
    clearInterval(this.watcher);
    const client = this.client;
    this.client = undefined;
    await this.closeClient(client);
  }

  private async retryConnection() {
    if (this.reconnecting || this.stopped) return;
    this.reconnecting = true;

    try {
      while (!this.stopped) {
        await delay(this.delays.next());
        if (this.stopped || await this.tryConnect()) return;
      }
    } finally {
      this.reconnecting = false;
    }
  }

  private async say(channel: string, message: string): Promise<void> {
    const client = this.client;
    if (!client) {
      logger.warn('Twitch chat is not connected; the message was not sent.');
      return;
    }

    try {
      await client.say(channel, message);
    } catch (error) {
      if (client.readyState() === 'CLOSED') {
        void this.retryConnection();
      } else {
        logger.error('Error sending a Twitch chat message:', error);
      }
    }
  }

  private async closeClient(client?: tmi.Client) {
    if (!client) return;
    client.removeAllListeners();
    try {
      await withTimeout(client.disconnect(), CLOSE_TIMEOUT_MS);
    } catch {
      // tmi.js rejects disconnect() when the socket is already closed, and a cut connection never closes.
    }
  }

  /**
   * tmi.js closes a connection that stops answering its pings, but Node's WebSocket then waits for an
   * answer that never comes, so no 'disconnected' is emitted: the state is what tells it is lost.
   */
  private watch(client: tmi.Client): void {
    clearInterval(this.watcher);
    this.watcher = setInterval(() => {
      if (client.readyState() === 'OPEN') return;
      clearInterval(this.watcher);
      logger.warn('Twitch chat stopped answering.');
      void this.retryConnection();
    }, STATE_CHECK_MS);
    this.watcher.unref();
  }

  private handleMessage(message: ChatMessage): void {
    const handler = this.handlers.get(message.channel.toLowerCase());
    if (!handler) {
      logger.warn(`Ignoring a chat message from a channel without a runtime: ${message.channel}`);
      return;
    }
    void (async () => handler(message))().catch((error: unknown) => {
      logger.error('Error in message handler:', error);
    });
  }

  private async tryConnect(): Promise<boolean> {
    try {
      const accessToken = await this.accessTokens.get(this.bot);
      if (!accessToken) return true;

      await this.closeClient(this.client);
      if (this.stopped) return true;

      const channels = [...this.handlers.keys()];
      logger.info(`Connecting to Twitch chat for channel: ${channels.join(', ')}...`);

      const client = new tmi.Client({
        identity: {
          username: this.bot.twitchUsername,
          password: `oauth:${accessToken}`,
        },
        channels,
        // This class reconnects: a client that did it too would come back next to its replacement.
        connection: { reconnect: false },
      });

      try {
        await withTimeout(client.connect(), CONNECTION_TIMEOUT_MS);
      } catch (error) {
        await this.closeClient(client);
        throw error;
      }
      if (this.stopped) {
        await this.closeClient(client);
        return true;
      }

      this.client = client;
      this.delays.connected();
      logger.info('Successfully connected to Twitch chat.');

      client.on('message', (channel, tags, message, self) => {
        this.handleMessage(toChatMessage(channel, tags, message, self));
      });

      client.on('disconnected', (reason: string) => {
        logger.warn(`Twitch chat disconnected: ${reason}`);
        void this.retryConnection();
      });

      this.watch(client);

      return true;
    } catch {
      logger.error('Chat error');
      return false;
    }
  }
}
