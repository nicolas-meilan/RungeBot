import {
  AI_API_KEY_VARIABLE,
  isReservedVariableName,
  normalizeUserVariableName,
  normalizeUserVariableValue,
} from '../configuration/chatCommandVariables';
import type { UserVariableRepository } from '../domain/ports';

/** Encrypted per-channel variables that command requests read as {NAME}, and the AI assistant's key. */
export interface VariableService {
  /** Creates or replaces a variable and returns its stored name. */
  setVariable: (channelId: number, rawName: string, rawValue: string) => Promise<string>;
  /** Returns false when the variable did not exist. */
  removeVariable: (channelId: number, rawName: string) => Promise<boolean>;
  /** Names only: values are secrets and are never listed. Reserved names (the AI key) are not variables. */
  listVariableNames: (channelId: number) => Promise<string[]>;
  /** Saves the AI assistant's API key, sent to the channel's AI server as a Bearer token. */
  setAiApiKey: (channelId: number, rawValue: string) => Promise<void>;
  /** Returns false when the channel had no key. */
  removeAiApiKey: (channelId: number) => Promise<boolean>;
  /** Whether the channel has a key; the key itself is never given back. */
  hasAiApiKey: (channelId: number) => Promise<boolean>;
}

export const createVariableService = ({ userVariables }: { userVariables: UserVariableRepository }): VariableService => ({
  setVariable: async (channelId, rawName, rawValue) => {
    const name = normalizeUserVariableName(rawName);
    await userVariables.setUserVariable(channelId, name, normalizeUserVariableValue(rawValue));
    return name;
  },
  removeVariable: async (channelId, rawName) => userVariables.removeUserVariable(channelId, normalizeUserVariableName(rawName)),
  listVariableNames: async (channelId) => (await userVariables.getUserVariableNames(channelId))
    .filter((name) => !isReservedVariableName(name)),
  setAiApiKey: async (channelId, rawValue) => {
    await userVariables.setUserVariable(channelId, AI_API_KEY_VARIABLE, normalizeUserVariableValue(rawValue));
  },
  removeAiApiKey: (channelId) => userVariables.removeUserVariable(channelId, AI_API_KEY_VARIABLE),
  hasAiApiKey: async (channelId) => (await userVariables.getUserVariableValue(channelId, AI_API_KEY_VARIABLE)) !== undefined,
});
