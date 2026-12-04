import tmi from 'tmi.js';
import logger from '../../utils/logger';
import { getBotTokens } from './auth';
import { delay } from '../../utils/system';

export type OnNewMessage = (props: {
  channel: string;
  tags: tmi.ChatUserstate;
  message: string;
  self: boolean;
}) => void;

class TwitchChatService {
  private static shared = new TwitchChatService();

  // Always points to the current client, so references kept by timers survive reconnections.
  public static chat: tmi.Client = TwitchChatService.shared.createChatProxy();

  private client?: tmi.Client;
  private reconnecting = false;
  private reconnectionRetries = 3;
  private reconnectionTime = 10000; // 10 seconds
  private currentRetries = 0;
  private botUsername!: string;
  private accountChatUsername!: string;
  private onNewMessage!: OnNewMessage;

  private constructor() {}

  public static async initialize(
    botUsername: string,
    accountChatUsername: string,
    onNewMessage: OnNewMessage
  ) {
    const service = TwitchChatService.shared;
    service.botUsername = botUsername;
    service.accountChatUsername = accountChatUsername;
    service.onNewMessage = onNewMessage;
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

  private createChatProxy(): tmi.Client {
    return new Proxy({} as tmi.Client, {
      get: (_target, prop) => {
        const client = this.client;
        if (!client) return undefined;

        const original = Reflect.get(client, prop, client);
        if (typeof original !== 'function') return original;
        if (prop === 'disconnect') return original.bind(client);

        return async (...args: unknown[]) => {
          try {
            return await original.apply(client, args);
          } catch (error) {
            if (client.readyState() === 'CLOSED') {
              await this.retryConnection();
            } else {
              logger.error(`Error in tmi.js client method ${String(prop)}:`, error);
            }
          }
        };
      },
    });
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
      const token = await getBotTokens({ avoidLogin: true });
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
          this.onNewMessage({ channel, tags, message, self });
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
