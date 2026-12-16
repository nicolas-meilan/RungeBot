import { describe, expect, it, vi } from 'vitest';
import type { ChatCommandRepository, ChatListRepository } from '@runge-bot/core/domain/ports';
import { createListService, MAX_LIST_EXPIRATION_MINUTES } from '@runge-bot/core/useCases/lists';

const setup = () => {
  const chatLists = { saveChatList: vi.fn(async () => true) } as unknown as ChatListRepository;
  const chatCommands = {
    getChatCommand: vi.fn((_channelId: number, alias: string) => (alias === '!premio' ? {} : undefined)),
  } as unknown as ChatCommandRepository;
  return { chatLists, service: createListService({ chatLists, chatCommands }) };
};

describe('ListService.saveList', () => {
  it('saves the trimmed name in lowercase, the item, and the normalized expiration', async () => {
    const { chatLists, service } = setup();
    await expect(service.saveList(1, ' Cola ', {
      initialItem: { key: 'ana', value: 'Ana' },
      expiration: { minutes: 30, action: ' {command=(!PREMIO {DATA.key})} ' },
    })).resolves.toBe(true);
    expect(chatLists.saveChatList).toHaveBeenCalledWith(1, 'cola', {
      initialItem: { key: 'ana', value: 'Ana' },
      expiration: { minutes: 30, action: '{command=(!premio {DATA.key})}' },
    });
  });

  it('keeps a removed expiration and an expiration without an action', async () => {
    const { chatLists, service } = setup();
    await service.saveList(1, 'cola', { expiration: null });
    await service.saveList(1, 'cola', { expiration: { minutes: 5 } });
    expect(vi.mocked(chatLists.saveChatList).mock.calls.map(([, , options]) => options?.expiration)).toEqual([null, { minutes: 5 }]);
  });

  it('normalizes list actions and forwards the duplicate-key setting', async () => {
    const { chatLists, service } = setup();
    await service.saveList(1, 'cola', { denyDuplicateKeys: true, onAddAction: ' {command=(!PREMIO {ITEM.key})} ', onRemoveAction: 'Chau {ITEM.value}' });
    expect(chatLists.saveChatList).toHaveBeenCalledWith(1, 'cola', {
      initialItem: undefined,
      expiration: undefined,
      settings: { denyDuplicateKeys: true, onAddAction: '{command=(!premio {ITEM.key})}', onRemoveAction: 'Chau {ITEM.value}' },
    });
  });

  it.each([0, 1.5, MAX_LIST_EXPIRATION_MINUTES + 1])('rejects an expiration of %s minutes without saving', async (minutes) => {
    const { chatLists, service } = setup();
    await expect(service.saveList(1, 'cola', { expiration: { minutes } })).rejects.toThrow('whole number of minutes');
    expect(chatLists.saveChatList).not.toHaveBeenCalled();
  });

  it('rejects, instead of throwing, invalid names and expiration actions', async () => {
    const { chatLists, service } = setup();
    const invalidName = service.saveList(1, '   ');
    const missingCommand = service.saveList(1, 'cola', { expiration: { minutes: 5, action: '{command=(!noexiste)}' } });
    await expect(invalidName).rejects.toThrow('between 1 and 100');
    await expect(missingCommand).rejects.toThrow('Command !noexiste not found.');
    expect(chatLists.saveChatList).not.toHaveBeenCalled();
  });
});
