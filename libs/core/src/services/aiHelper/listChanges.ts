/*
 * Nested functions are what models get wrong the most, so what a command, event, or timer does to the
 * lists comes as plain data, and the template is written here.
 */

const ACTIONS = ['add', 'remove', 'set', 'increase', 'empty'] as const;

export interface ListChange {
  do: typeof ACTIONS[number];
  list: string;
  /** Which item: a text or a {VARIABLE}. */
  key: string;
  value: string;
  by: number;
}

/** What is wrong with the changes, for the model to fix. */
export class ListChangeError extends Error {}

const textOr = (value: unknown, fallback: string): string => (
  typeof value === 'string' && value.trim() ? value.trim() : typeof value === 'number' ? String(value) : fallback
);

/** Something people write, saved under the name of who writes it: the second one of each would be lost. */
export const isLostWhenRepeated = ({ do: action, key, value }: ListChange): boolean => action === 'add' && /^\{USER\.\w+\}$/.test(key) && /\{(?:VALUE|[a-z]\w*)\}/.test(value);

/** The `changes` a tool got; `nameOf` validates the name of a list. */
export const parseListChanges = (raw: unknown, nameOf: (name: string) => string): ListChange[] => {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new ListChangeError('changes must be a list of objects like {"do":"add","list":"name"}.');
  return raw.map((entry: unknown) => {
    const change = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    const action = ACTIONS.find((option) => option === change.do);
    if (!action) throw new ListChangeError(`do must be ${ACTIONS.join(', ')}.`);
    if (typeof change.list !== 'string') throw new ListChangeError('Each change needs its list.');
    // Adding the item "1" for somebody is how some models give a point.
    const amount = action === 'add' && change.key !== undefined && /^\s*[-+]?\d+\s*$/.test(String(change.value)) ? Number(change.value) : 0;
    const by = amount || (change.by === undefined || change.by === null ? 1 : Number(change.by));
    if (!Number.isFinite(by)) throw new ListChangeError('by must be a number.');
    return { do: amount ? 'increase' : action, list: nameOf(change.list), key: textOr(change.key, '{USER.username}'), value: textOr(change.value, '{USER.displayName}'), by };
  });
};

const add = ({ list, key }: ListChange, value: string): string => `{addlistitem=(${list}, {"key":${JSON.stringify(key)},"value":${value}})}`;
const silent = (template: string): string => `{silent=(${template})}`;
/** A comma separates the values of a function, unless they are quoted. */
const quoteKey = (key: string): string => (/[,"'()]/.test(key) ? JSON.stringify(key) : key);
/** A / separates the parts of an if, and an odd quote or parenthesis breaks it. */
export const quoteBranch = (text: string): string => (/[/"'()]/.test(text) ? `"${text.replace(/["\\]/g, '\\$&')}"` : text);

const write = (change: ListChange): string => {
  const { list, value, by } = change;
  const key = quoteKey(change.key);
  switch (change.do) {
  case 'add': return silent(add(change, JSON.stringify(value)));
  case 'remove': return silent(`{removelistitem=(${list}, ${key})}`);
  // What is not there yet is added first; when it is, adding changes nothing.
  case 'set': return silent(add(change, JSON.stringify(value))) + silent(`{updatelistitem=(${list}, ${key}, {"value":${JSON.stringify(value)}})}`);
  case 'increase': return silent(add(change, '0'))
    + silent(`{updatelistitem=(${list}, ${key}, {"value":{math=({LIST.${list}.find(${change.key}).value} + ${by < 0 ? `(${by})` : by})}})}`);
  case 'empty': return silent(`{cleanlist=(${list})}`);
  }
};

/**
 * The template that makes the changes and writes `response`. With `otherwise`, the first item added or
 * removed decides: that text goes when it was already there, or was not. The other changes always work,
 * so there it is left out.
 */
export const writeListChanges = (changes: ListChange[], response: string, otherwise?: string): string => {
  const picked = /\{random=\(\s*\{?LIST\./i;
  if (changes.some((change) => change.do === 'remove' && picked.test(change.key))) {
    throw new ListChangeError('Each random picks again: that would remove another item, not the one the response shows. Leave that change out. Nothing was saved.');
  }
  const added = changes.find(({ do: action, list, key }) => {
    const item = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return action !== 'remove' && action !== 'empty'
      && new RegExp(`\\bLIST\\.${list}\\.(?:value(?:\\.0)?|find\\(\\s*${item}\\s*\\)\\.\\w+)\\s*\\}?\\s*[=!]=\\s*(?:void\\b|""|'')`, 'i').test(response);
  });
  if (added) {
    throw new ListChangeError(`response asks whether something is missing in the list ${added.list}, but by then the change was made and it is there. ${
      added.do === 'add' ? 'Write in response only the text for who was just added, without that if, and in otherwise the text for who was already there.' : 'Write it without that if.'
    } Nothing was saved.`);
  }
  const deciding = otherwise ? changes.find((change) => change.do === 'add' || change.do === 'remove') : undefined;
  const rest = changes.filter((change) => change !== deciding);
  const before = rest.filter((change) => change.do !== 'empty').map(write).join('');
  // Emptied last: the response may still show what was there.
  const done = `${before}${response}${rest.filter((change) => change.do === 'empty').map(write).join('')}`;
  if (!deciding) return done;
  const condition = deciding.do === 'add' ? add(deciding, JSON.stringify(deciding.value)) : `{removelistitem=(${deciding.list}, ${quoteKey(deciding.key)})}`;
  return `{if=(${condition} == true / ${quoteBranch(done)} / ${quoteBranch(otherwise!)})}`;
};
