import tmi from 'tmi.js';
import logger from '@twitch-bot/core/utils/logger';
import { delay } from '@twitch-bot/core/utils/system';
import { ChatMessage, ChatPort } from '@twitch-bot/core/domain/chat';
import type { AccessTokens, TwitchAccount } from '@twitch-bot/core/domain/channel';
import { toChatMessage } from './chatMapper';

export type OnNewMessage = (message: ChatMessage) => void | Promise<void>;

const RECONNECTION_RETRIES = 3;
const RECONNECTION_TIME = 10000; // 10 seconds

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
  private currentRetries = 0;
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

  /** Connects to every joined channel, retrying up to three times. */
  public async connect(): Promise<void> {
    this.stopped = false;
    if (!(await this.tryConnect())) await this.retryConnection();
  }

  /** Disconnects for good: no more reconnections or messages. */
  public async stop(): Promise<void> {
    this.stopped = true;
    const client = this.client;
    this.client = undefined;
    await this.closeClient(client);
  }

  private async retryConnection() {
    if (this.reconnecting || this.stopped) return;
    this.reconnecting = true;

    try {
      while (this.currentRetries < RECONNECTION_RETRIES) {
        await delay(RECONNECTION_TIME);
        if (this.stopped) return;
        this.currentRetries += 1;
        if (await this.tryConnect()) return;
      }
      logger.error('Error connecting chat');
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
        await this.retryConnection();
      } else {
        logger.error('Error sending a Twitch chat message:', error);
      }
    }
  }

  private async closeClient(client?: tmi.Client) {
    if (!client) return;
    client.removeAllListeners();
    try {
      await client.disconnect();
    } catch {
      // tmi.js rejects disconnect() when the socket is already closed.
    }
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
      });

      try {
        await client.connect();
      } catch (error) {
        await this.closeClient(client);
        throw error;
      }
      if (this.stopped) {
        await this.closeClient(client);
        return true;
      }

      this.client = client;
      logger.info('Successfully connected to Twitch chat.');

      client.on('message', (channel, tags, message, self) => {
        this.currentRetries = 0;
        this.handleMessage(toChatMessage(channel, tags, message, self));
      });

      client.on('disconnected', (reason: string) => {
        logger.warn(`Twitch chat disconnected: ${reason}`);
        void this.retryConnection();
      });

      return true;
    } catch {
      logger.error('Chat error');
      return false;
    }
  }
}
