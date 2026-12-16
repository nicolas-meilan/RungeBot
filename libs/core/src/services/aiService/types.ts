export type ChatRole = 'system' | 'user' | 'assistant';

export type ChatMessage = {
  role: ChatRole;
  content: string;
};

export type MemoryMessage = {
  username: string;
  role: Extract<ChatRole, 'user' | 'assistant'>;
  content: string;
};

export type AiCommand = {
  name: string;
  value: string;
};

export type AiResult = {
  /** The model chose not to answer: the bot replies with a fixed message. */
  declined?: boolean;
  answer?: string;
  command?: AiCommand;
};

const isRecord = (value: unknown): value is Record<string, unknown> => (
  !!value && typeof value === 'object' && !Array.isArray(value)
);

const parseCommand = (value: unknown): AiCommand | undefined | null => {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value) || typeof value.name !== 'string' || typeof value.value !== 'string') return null;

  const normalizedName = value.name.toLowerCase();

  return {
    name: normalizedName.startsWith('!') ? normalizedName : `!${normalizedName}`,
    value: value.value.trim(),
  };
};

export const parseAiRawResult = (content: string): AiResult | undefined => {
  try {
    const parsed: unknown = JSON.parse(content);
    if (!isRecord(parsed)) return;

    // Servers without JSON Schema may leave the decision out: then the other fields tell it.
    if (parsed.decision === 'DECLINE') return { declined: true };

    const command = parsed.decision === 'CONVERSATION' ? undefined : parseCommand(parsed.command);
    if (command === null) return;

    const answer = typeof parsed.answer === 'string'
      ? parsed.answer.replace(/^!/, '').trim()
      : undefined;

    if (!answer && !command) return;

    return { answer, command };
  } catch {
    return;
  }
};
