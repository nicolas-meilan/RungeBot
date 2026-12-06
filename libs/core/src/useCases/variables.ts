import { normalizeUserVariableName, normalizeUserVariableValue } from '../configuration/chatCommandVariables';
import type { UserVariableRepository } from '../domain/ports';

/** Encrypted per-channel variables that command requests read as {NAME}. */
export interface VariableService {
  /** Creates or replaces a variable and returns its stored name. */
  setVariable: (channelId: number, rawName: string, rawValue: string) => Promise<string>;
  /** Returns false when the variable did not exist. */
  removeVariable: (channelId: number, rawName: string) => Promise<boolean>;
  /** Names only: values are secrets and are never listed. */
  listVariableNames: (channelId: number) => Promise<string[]>;
}

export const createVariableService = ({ userVariables }: { userVariables: UserVariableRepository }): VariableService => ({
  setVariable: async (channelId, rawName, rawValue) => {
    const name = normalizeUserVariableName(rawName);
    await userVariables.setUserVariable(channelId, name, normalizeUserVariableValue(rawValue));
    return name;
  },
  removeVariable: async (channelId, rawName) => userVariables.removeUserVariable(channelId, normalizeUserVariableName(rawName)),
  listVariableNames: (channelId) => userVariables.getUserVariableNames(channelId),
});
