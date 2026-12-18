import { useCallback, useState } from 'react';

const same = (first: unknown, second: unknown): boolean => JSON.stringify(first) === JSON.stringify(second);

/** The new stored values, except in the fields the person changed. */
const keepEdits = <T extends object>(form: T, baseline: T, stored: T): T => {
  const merged = { ...stored };
  for (const key of Object.keys(form) as (keyof T)[]) if (!same(form[key], baseline[key])) merged[key] = form[key];
  return merged;
};

/**
 * The fields of an item being edited. `stored` is the item as the panel has it now: when it changes elsewhere (the AI
 * helper, the chat, another tab), the fields nobody touched follow it. `dirty` compares with what is stored, so only
 * the person's changes count. Give the form a `key` per item: another item is another form.
 */
export const useItemForm = <T extends object>(stored: T, draft?: T) => {
  const [state, setState] = useState(() => ({ stored, baseline: stored, form: draft ?? stored }));
  let current = state;
  if (!same(stored, state.stored)) {
    current = { stored, baseline: stored, form: keepEdits(state.form, state.baseline, stored) };
    setState(current);
  }
  const setForm = useCallback((change: T | ((previous: T) => T)) => setState((previous) => ({
    ...previous, form: typeof change === 'function' ? change(previous.form) : change,
  })), []);
  const set = useCallback(<K extends keyof T>(key: K, value: T[K]) => setForm((previous) => ({ ...previous, [key]: value })), [setForm]);
  /** What was sent is stored: only what changes after it is unsaved. */
  const markSaved = useCallback((saved: T) => setState((previous) => ({ ...previous, baseline: saved })), []);
  return { form: current.form, baseline: current.baseline, dirty: !same(current.form, current.baseline), setForm, set, markSaved };
};
