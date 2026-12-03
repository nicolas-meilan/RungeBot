import { PLAYERS_QUEUE_PRIORITY_BENEFITS } from '../configuration/chat';
import { getConfiguredChatCommandOwnerTwitchId } from '../db/chatCommands';
import {
  ensureChatList,
  addUniqueChatListItem,
  getChatLists,
  removeChatListItem,
  updateChatListItem,
  getChatListAvailability,
  setChatListAvailability,
  type ChatListItem,
} from '../db/chatLists';
import { normalizeTwitchUsername } from '../utils/twitchUsername';

export const VIP_TIME_ADVANTAGE = 5;
export const SUB_TIME_ADVANTAGE = 10;

type QueueItem = ChatListItem & {
  key: string;
  value: string;
  username: string;
  isMod: boolean;
  isVip: boolean;
  isSub: boolean;
  isFollower: boolean;
  isBroadcaster: boolean;
  addedManuallyWithPriority: boolean;
  order: number;
  display: string;
};

type QueueUser = {
  username: string;
  isMod: boolean;
  isVip: boolean;
  isSub: boolean;
  isFollower: boolean;
  addedManuallyWithPriority?: boolean;
};

const BROADCAST_USERNAME = process.env.BROADCAST_USERNAME || '';
const PLAYERS_LIST_NAME = 'jugadores';

class GameQueue {

  getPriorityBenefitsDescription(): string {
    return PLAYERS_QUEUE_PRIORITY_BENEFITS
      .replace('__SUB__', `${SUB_TIME_ADVANTAGE}`)
      .replace('__VIP__', `${VIP_TIME_ADVANTAGE}`);
  }

  #normalizeUsername(username: string): string | undefined {
    return normalizeTwitchUsername(username || '');
  }

  #getTimeDiscount(user: Partial<QueueItem>): number {
    if (user.isSub && user.isVip) return SUB_TIME_ADVANTAGE * 60 * 1000;
    if (user.isSub) return SUB_TIME_ADVANTAGE * 60 * 1000;
    if (user.isVip) return VIP_TIME_ADVANTAGE * 60 * 1000;
    return 0;
  }

  #getOrder(user: Partial<QueueItem>, joinedAt = Date.now()): number {
    if (user.isBroadcaster) return -2;
    if (user.addedManuallyWithPriority) return -1;
    if (user.isMod) return 0;
    return joinedAt - this.#getTimeDiscount(user);
  }

  #getExtraUserData(user: Partial<QueueItem>): string {
    if (user.isBroadcaster) return '\u{1F451} (Streamer)';
    if (user.isMod) return '\u{1F6E1}\uFE0F (Mod)';
    if (user.addedManuallyWithPriority) return '\u{1F680} (Invitado/a)';
    if (user.isSub) return `\u{1F3C5} +${SUB_TIME_ADVANTAGE} (Suscriptor/a)`;
    if (user.isVip) return `\u{1F48E} +${VIP_TIME_ADVANTAGE} (VIP)`;
    if (user.isFollower) return '\u{1F917} +0 (Seguidor/a)';
    return '';
  }
  async #ensureQueue(): Promise<QueueItem[]> {
    const ownerId = getConfiguredChatCommandOwnerTwitchId();
    const broadcaster = this.#normalizeUsername(BROADCAST_USERNAME) || BROADCAST_USERNAME.toLowerCase();
    const initialItems: QueueItem[] = broadcaster ? [{
      key: broadcaster,
      value: broadcaster,
      username: broadcaster,
      isMod: true,
      isVip: true,
      isSub: true,
      isFollower: true,
      isBroadcaster: true,
      addedManuallyWithPriority: false,
      order: -2,
      display: '',
    }] : [];
    await ensureChatList(ownerId, PLAYERS_LIST_NAME, initialItems);
    const lists = await getChatLists(ownerId);
    return (lists[PLAYERS_LIST_NAME] || []) as QueueItem[];
  }

  async ensureInitialized(): Promise<void> {
    await this.#ensureQueue();
    await this.#refreshDisplay();
  }

  #sort(items: QueueItem[]): QueueItem[] {
    return items
      .map((item, index) => ({ item, index }))
      .sort((left, right) => left.item.order - right.item.order || left.index - right.index)
      .map(({ item }) => item);
  }

  async #refreshDisplay(items?: QueueItem[]): Promise<QueueItem[]> {
    const ownerId = getConfiguredChatCommandOwnerTwitchId();
    const ordered = this.#sort(items || await this.#ensureQueue());
    for (const [index, item] of ordered.entries()) {
      const display = `${index + 1}. @${item.username} ${this.#getExtraUserData(item)}`;
      if (item.display !== display) {
        const updated = { ...item, display };
        await updateChatListItem(ownerId, PLAYERS_LIST_NAME, item.key, updated);
        item.display = display;
      }
    }
    return ordered;
  }

  async stopJoin(): Promise<void> { await setChatListAvailability(getConfiguredChatCommandOwnerTwitchId(), PLAYERS_LIST_NAME, false); }
  async resumeJoin(): Promise<void> { await setChatListAvailability(getConfiguredChatCommandOwnerTwitchId(), PLAYERS_LIST_NAME, true); }
  async isJoinStopped(): Promise<boolean> { return !(await getChatListAvailability(getConfiguredChatCommandOwnerTwitchId(), PLAYERS_LIST_NAME)); }

  async joinQueue(user: QueueUser, onJoinStopped?: () => void): Promise<boolean> {
    const items = await this.#ensureQueue();
    if (await this.isJoinStopped()) {
      onJoinStopped?.();
      return false;
    }
    const username = this.#normalizeUsername(user.username);
    if (!username) return false;
    if (items.some((item) => item.key === username) || username === this.#normalizeUsername(BROADCAST_USERNAME)) return false;
    const item: QueueItem = {
      ...user,
      key: username,
      value: username,
      username,
      isBroadcaster: false,
      addedManuallyWithPriority: false,
      order: this.#getOrder(user),
      display: '',
    };
    const inserted = await addUniqueChatListItem(getConfiguredChatCommandOwnerTwitchId(), PLAYERS_LIST_NAME, item);
    if (inserted === false) return false;
    await this.#refreshDisplay();
    return true;
  }

  async getOrderedQueue(): Promise<string> {
    const ordered = await this.#refreshDisplay();
    return `\u{1F3AE} ${ordered
      .map((player, index) => `${index + 1}. @${player.username} ${this.#getExtraUserData(player)}`)
      .join(' \u{1F3AE} ')}`;
  }
  async moveToEndFromQueue(username: string): Promise<boolean> {
    const normalized = this.#normalizeUsername(username);
    if (!normalized) return false;
    const items = await this.#ensureQueue();
    const selected = items.find((player) => player.key === normalized);
    if (!selected || selected.isBroadcaster) return false;
    const peers = items.filter((player) => player.key !== normalized
      && player.isMod === selected.isMod
      && player.addedManuallyWithPriority === selected.addedManuallyWithPriority);
    let order: number;
    if (selected.isMod || selected.addedManuallyWithPriority) {
      const base = selected.addedManuallyWithPriority ? -1 : 0;
      order = Math.max(base, ...peers.map((player) => player.order)) + 0.001;
    } else {
      order = this.#getOrder(selected, Date.now());
    }
    await updateChatListItem(getConfiguredChatCommandOwnerTwitchId(), PLAYERS_LIST_NAME, selected.key, { ...selected, order });
    await this.#refreshDisplay();
    return true;
  }

  async removeFromQueue(username: string): Promise<boolean> {
    const normalized = this.#normalizeUsername(username);
    if (!normalized || normalized === this.#normalizeUsername(BROADCAST_USERNAME)) return false;
    const removed = await removeChatListItem(getConfiguredChatCommandOwnerTwitchId(), PLAYERS_LIST_NAME, normalized);
    if (removed) await this.#refreshDisplay();
    return removed;
  }

  async joinQueueManually(value: string, maxPriority?: boolean): Promise<boolean> {
    await this.#ensureQueue();
    if (await this.isJoinStopped()) return false;
    const username = this.#normalizeUsername(value);
    if (!username || username === this.#normalizeUsername(BROADCAST_USERNAME)) return false;
    const items = await this.#ensureQueue();
    const alreadyExists = items.some((player) => player.key === username);
    if (alreadyExists && !maxPriority) return false;
    if (alreadyExists) await this.removeFromQueue(username);
    const item: QueueItem = {
      key: username,
      value: username,
      username,
      isMod: false,
      isVip: false,
      isSub: false,
      isFollower: false,
      isBroadcaster: false,
      addedManuallyWithPriority: !!maxPriority,
      order: 0,
      display: '',
    };
    item.order = this.#getOrder(item);
    const inserted = await addUniqueChatListItem(getConfiguredChatCommandOwnerTwitchId(), PLAYERS_LIST_NAME, item);
    if (inserted === false) return false;
    await this.#refreshDisplay();
    return true;
  }
}

const gameQueue = new GameQueue();
export default gameQueue;
