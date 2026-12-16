import { describe, expect, it, vi } from 'vitest';
import type { ChannelSettingsRepository } from '@runge-bot/core/domain/ports';
import { createChannelSettingsService, parseChannelSettingKey } from '@runge-bot/core/useCases/channelSettings';

const setup = () => {
  const channelSettings = { saveChannelSettings: vi.fn(async () => undefined) } as unknown as ChannelSettingsRepository;
  return { channelSettings, service: createChannelSettingsService({ channelSettings }) };
};

describe('ChannelSettingsService.setSetting', () => {
  it.each([
    ['aiurl', ' http://localhost:1234/ ', 'aiUrl', 'http://localhost:1234/'],
    ['aiHelperEnabled', 'off', 'aiHelperEnabled', false],
    ['aiChatEnabled', 'false', 'aiChatEnabled', false],
    ['aiChatLanguage', 'en', 'aiChatLanguage', 'en'],
    ['aiCooldownSeconds', '0', 'aiCooldownSeconds', 0],
    ['aiCooldownSeconds', '120', 'aiCooldownSeconds', 120],
    ['aiModel', '  Qwen 3  ', 'aiModel', 'Qwen 3'],
    ['AIMEMORYMESSAGES', ' 12 ', 'aiMemoryMessages', 12],
    ['aiTrigger', '@ia', 'aiTrigger', '@ia'],
    ['allowModAdminCommands', 'ON', 'allowModAdminCommands', true],
    ['allowModAdminCommands', 'false', 'allowModAdminCommands', false],
    ['commandPrefix', ' ? ', 'commandPrefix', '?'],
    ['commandPrefix', '!', 'commandPrefix', '!'],
  ])('saves %s = %j as %s = %j', async (rawKey, rawValue, key, value) => {
    const { channelSettings, service } = setup();
    await expect(service.setSetting(7, rawKey, rawValue)).resolves.toEqual({ key, value });
    expect(channelSettings.saveChannelSettings).toHaveBeenCalledWith(7, { [key]: value });
  });

  it.each([
    ['aiUrl', 'localhost:1234', 'aiUrl must be an http or https URL.'],
    ['aiUrl', 'not a url', 'aiUrl must be an http or https URL.'],
    ['aiUrl', `https://${'a'.repeat(500)}`, 'aiUrl must have between 1 and 500 characters.'],
    ['aiModel', '   ', 'aiModel must have between 1 and 200 characters.'],
    ['aiModel', 'a\tb', 'aiModel must have between 1 and 200 characters.'],
    ['aiMemoryMessages', '0', 'aiMemoryMessages must be a whole number between 1 and 50.'],
    ['aiMemoryMessages', '51', 'aiMemoryMessages must be a whole number between 1 and 50.'],
    ['aiMemoryMessages', '2.5', 'aiMemoryMessages must be a whole number between 1 and 50.'],
    ['aiCooldownSeconds', '-1', 'aiCooldownSeconds must be a whole number between 0 and 3600.'],
    ['aiCooldownSeconds', '3601', 'aiCooldownSeconds must be a whole number between 0 and 3600.'],
    ['aiCooldownSeconds', '1.5', 'aiCooldownSeconds must be a whole number between 0 and 3600.'],
    ['aiChatLanguage', 'fr', 'aiChatLanguage must be en or es.'],
    ['aiTrigger', '!ia', 'aiTrigger cannot start with !, which can start commands.'],
    ['aiTrigger', '?ia', 'aiTrigger cannot start with ?, which can start commands.'],
    ['commandPrefix', '/', 'commandPrefix must be one of these symbols: ! # $ % & * + - : ; = ? ^ ~ |'],
    ['commandPrefix', '.', 'commandPrefix must be one of these symbols:'],
    ['commandPrefix', '@', 'commandPrefix must be one of these symbols:'],
    ['commandPrefix', '!!', 'commandPrefix must be one of these symbols:'],
    ['commandPrefix', 'a', 'commandPrefix must be one of these symbols:'],
    ['aiTrigger', 'hey bot', 'aiTrigger cannot contain spaces.'],
    ['aiTrigger', 'x'.repeat(51), 'aiTrigger must have between 1 and 50 characters.'],
    ['allowModAdminCommands', 'yes', 'allowModAdminCommands must be true or false.'],
    ['obsPassword', 'x', 'Unknown setting "obsPassword". Settings: allowModAdminCommands, aiUrl, aiHelperEnabled, aiChatEnabled, aiChatLanguage, aiModel, aiMemoryMessages, aiCooldownSeconds, aiTrigger, allowModPanel, commandPrefix.'],
  ])('rejects %s = %j', async (key, value, message) => {
    const { channelSettings, service } = setup();
    await expect(service.setSetting(7, key, value)).rejects.toThrow(message);
    expect(channelSettings.saveChannelSettings).not.toHaveBeenCalled();
  });
});

describe('ChannelSettingsService', () => {
  it('puts a setting back to its default', async () => {
    const { channelSettings, service } = setup();
    await expect(service.resetSetting(7, 'AIURL')).resolves.toBe('aiUrl');
    expect(channelSettings.saveChannelSettings).toHaveBeenCalledWith(7, { aiUrl: null });
  });

  it('saves the moderator option from the chat', async () => {
    const { channelSettings, service } = setup();
    await service.setAllowModAdminCommands(7, true);
    expect(channelSettings.saveChannelSettings).toHaveBeenCalledWith(7, { allowModAdminCommands: true });
  });

  it('finds a setting by name in any case', () => {
    expect(parseChannelSettingKey(' AiTrigger ')).toBe('aiTrigger');
  });
});
