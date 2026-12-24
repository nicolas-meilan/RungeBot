/** What is wrong with a template, for the model to fix. */
export class TemplateCheckError extends Error {}

/** It shows something no variable has. It may be out there: in Twitch, or in a website. */
export class UnknownValueError extends TemplateCheckError {}

/** It has a link or an account nobody gave: the person has to be asked. */
export class MissingFactError extends TemplateCheckError {}

/** Models leave a gap with these names when they do not know the accounts of the person. */
export const isAccountName = (name: string): boolean => /^(?:twitter|instagram|ig|facebook|tiktok|youtube|discord|threads|bluesky|kick)(?:_?(?:url|link|user|handle|account))?$/i.test(name);
