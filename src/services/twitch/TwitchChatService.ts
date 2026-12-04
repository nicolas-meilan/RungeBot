import tmi from 'tmi.js';
import logger from '../../utils/logger';
import { getBotTokens } from './auth';
import { delay } from '../../utils/system';
import { ChatMessage, ChatPort } from '../../domain/chat';
import type { Repositories } from '../../db/repositories';
import { toChatMessage } from './chatMapper';

export type OnNewMessage = (message: ChatMessage) => void;

class TwitchChatService {
  private static shared = new TwitchChatService();

  // Always sends through the current client, so references kept by timers survive reconnections.
  public static chat: ChatPort = {
    say: (channel, message) => TwitchChatService.shared.say(channel, message),
  };

  private client?: tmi.Client;
  private reconnecting = false;
  private reconnectionRetries = 3;
  private reconnectionTime = 10000; // 10 seconds
  private currentRetries = 0;
  private botUsername!: string;
  private accountChatUsername!: string;
  private onNewMessage!: OnNewMessage;
  private repos!: Repositories;

  private constructor() {}

  public static async initialize(
    botUsername: string,
    accountChatUsername: string,
    onNewMessage: OnNewMessage,
    repos: Repositories,
  ) {
    const service = TwitchChatService.shared;
    service.botUsername = botUsername;
    service.accountChatUsername = accountChatUsername;
    service.onNewMessage = onNewMessage;
    service.repos = repos;
    if (!(await service.tryConnect())) await service.retryConnection();
  }

  private async retryConnection() {
    if (this.reconnecting) return;
    this.reconnecting = true;

    try {
      while (this.currentRetries < this.reconnectionRetries) {
        await delay(this.reconnectionTime);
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

  private async tryConnect(): Promise<boolean> {
    try {
      const token = await getBotTokens(this.repos, { avoidLogin: true });
      if (!token) return true;

      await this.closeClient(this.client);

      logger.info(`Connecting to Twitch chat for channel: ${this.accountChatUsername}...`);

      const client = new tmi.Client({
        identity: {
          username: this.botUsername,
          password: `oauth:${token.access_token}`,
        },
        channels: [this.accountChatUsername],
      });

      try {
        await client.connect();
      } catch (error) {
        await this.closeClient(client);
        throw error;
      }

      this.client = client;
      logger.info('Successfully connected to Twitch chat.');

      client.on('message', (channel, tags, message, self) => {
        try {
          this.currentRetries = 0;
          this.onNewMessage(toChatMessage(channel, tags, message, self));
        } catch {
          logger.error('Error in message handler:');
        }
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

export default TwitchChatService;
