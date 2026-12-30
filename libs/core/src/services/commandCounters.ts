/** {COUNTER...} in a template: the number of the command that runs, and those of the others by their alias. */
export interface TemplateCounters {
  /** Only in a command: an event, a reaction, and a timer have no counter of their own. */
  own?: number;
  of: (alias: string) => number | undefined;
}

export const MAX_COMMAND_COUNTER = 999_999_999;

export const isCommandCounter = (value: unknown): value is number => (
  Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= MAX_COMMAND_COUNTER
);

/** Whether a command shows its own counter, and so adds one each time it runs: {COUNTER}, not {COUNTER.alias}. */
export const showsOwnCounter = (template: string): boolean => /(?<![\w.])COUNTER(?![\w.])/.test(template);
