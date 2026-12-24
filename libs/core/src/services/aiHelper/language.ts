/*
 * The tools answer in English, and small models go on in it, or in any other language when they are only
 * told "the language of the person". Named, they follow it. What is not clear is left for the model to say.
 */
const WORDS: Record<string, string> = {
  Spanish: 'el los las del al y en cuando cuándo mi mis hola gracias quiero querés quieres podés puedes hacé haceme hacelo armame poné poneme decí hay están muestre muestra con cada alguien pasame que la comando comandos crea creá crear cómo qué',
  English: 'the and when my is are of to with that make want command commands show shows please how what does someone add every create',
  // Only so that they are not taken for one of those.
  other: 'o os um uma não quando meu minha do da para você il di che per quando mio gli le les des une est pour avec et mon ma quand je son nom der die das und ich ist mit wenn mein ein eine',
};
const DICTIONARY = Object.entries(WORDS).map(([language, words]) => [language, new Set(words.split(' '))] as const);

const languageOfText = (text: string): string | undefined => {
  const words = text.toLowerCase().match(/[\p{L}]+/gu) ?? [];
  const [first, second] = DICTIONARY
    .map(([language, known]) => ({ language, count: words.filter((word) => known.has(word)).length }))
    .sort((one, other) => other.count - one.count);
  return first.count > second.count ? first.language : undefined;
};

/** The language of the last message that has one: "dale" or a link has none. */
export const languageOf = (messages: readonly string[]): string => {
  const language = messages.map(languageOfText).filter(Boolean).pop();
  return language && language !== 'other' ? language : 'the language of the person\'s message';
};
