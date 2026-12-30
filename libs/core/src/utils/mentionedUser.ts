/**
 * Who a message names: the first @name, or its first word when `firstWord` (`!hug ana`). Without the @, as a
 * display name is. Undefined when it names nobody.
 */
export const findMentionedUser = (text: string, { firstWord = true } = {}): string | undefined => {
  const mention = /@([\p{L}\p{N}_]+)/u.exec(text)?.[1];
  if (mention || !firstWord || text.trimStart().startsWith('{')) return mention;
  return /[\p{L}\p{N}_]+/u.exec(text)?.[0];
};
