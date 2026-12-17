/** What is wrong with a template, for the model to fix. */
export class TemplateCheckError extends Error {}

/** It shows something no variable has. It may be out there: in Twitch, or in a website. */
export class UnknownValueError extends TemplateCheckError {}
