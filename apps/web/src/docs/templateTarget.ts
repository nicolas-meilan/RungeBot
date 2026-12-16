/** Where the cursor goes after inserting: in the first blank to fill of a function, before a closing .}, or at the end. */
export const caretOffset = (text: string): number => {
  const blank = /=\(!?(?=[\s,)])/.exec(text);
  if (blank) return blank.index + blank[0].length;
  const parentheses = text.indexOf('()');
  if (parentheses >= 0) return parentheses + 1;
  if (text.endsWith('.}')) return text.length - 1;
  return text.length;
};

/** A field the help can insert into: the text goes where the cursor was, which stays after it. */
export interface TemplateTarget {
  insert: (text: string) => void;
  /** Puts the focus back on the field, with the cursor after the last insertion. */
  focus: () => void;
}
