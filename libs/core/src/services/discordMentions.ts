/*
 * A mention notifies in Discord only when the streamer wrote it in a template: never when it arrives in what a
 * viewer typed or in any other value. The written ones are set apart before the template is rendered.
 */
const MENTION = /@everyone|@here|<@[!&]?\d+>/g;
const MARK = /\uE000(\d+)\uE001/g;

export const protectMentions = () => {
  const written: string[] = [];
  const protect = (template: string): string => template.replace(/[\uE000\uE001]/g, '')
    .replace(MENTION, (mention) => `\uE000${written.push(mention) - 1}\uE001`);
  const restore = (text: string): string => text.replace(MARK, (_, index: string) => written[Number(index)] ?? '');
  /** For Discord: whatever mention was not written in the template is shown as text. */
  const forDiscord = (text: string): string => restore(text.replace(/@(?=everyone|here)|<(?=@)/g, '$&\u200B'));
  return { protect, restore, forDiscord };
};
