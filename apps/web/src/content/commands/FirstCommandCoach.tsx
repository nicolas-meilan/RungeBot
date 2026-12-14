import type { Language } from '../../i18n';

/** A simple localized greeting that is editable before it is saved. */
export const firstCommandInitial = (language: Language) => ({
  aliases: language === 'es' ? '!hola' : '!hello',
  response: language === 'es' ? '¡Hola, {USER.displayName}! Qué bueno verte por aquí 💜' : 'Hi, {USER.displayName}! Great to see you here 💜',
});
