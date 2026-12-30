import type { AiHelperPreset } from '@runge-bot/contracts/aiHelper';
import type { Command } from '@runge-bot/contracts/channels';
import { fitSubcommands, isSameDefinition, twitchPreset, twitchPresets } from '../content/commands/twitchPresets';
import type { DocsLanguage as Language } from '../docs/model';

/*
 * The Twitch presets a message to the AI helper may be asking for, found by its words. It spends no
 * tokens: the server asks the model only about these few, and only when there are any.
 */

/** What else people call what each preset does, in both languages; its names and descriptions count too. */
const WORDS: Record<string, string> = {
  title: 'nombre name',
  category: 'juego game',
  tags: 'etiquetas',
  language: 'idioma lenguaje',
  marker: 'marca momento highlight',
  clip: 'clipear clips',
  playing: 'juego juega jugas game juegas',
  uptime: 'arranque empece prendido directo vivo transmitiendo online',
  viewers: 'espectadores viendo mirando audiencia watching',
  followers: 'seguidores follows',
  followage: 'sigue siguiendo follow following sigo',
  'followage-of': 'sigue siguiendo follow following otra otro',
  'account-age': 'cuenta antiguedad creada old',
  subs: 'suscriptores subscribers',
  'my-sub': 'suscripto suscrito subscribed suscripcion sub',
  'top-bits': 'ranking cheers donadores',
  'top-clip': 'popular',
  'last-vod': 'directo grabado grabacion previous anterior',
  'next-stream': 'agenda horario proxima',
  'marry-kill': 'casar casarse casamiento matar aventura marry kill fling destiny',
  dice: 'dados tirar roll die',
  lurk: 'lurkear lurkeo lurking lurker',
  'shoutout-text': 'recomendar recomienda shoutout promocionar',
  shoutout: 'oficial official',
  vip: 'dar regalar',
  unvip: 'vip sacar quitar saca sacal remove',
  timeout: 'callar silenciar mutear mute suspender',
  ban: 'banear prohibir echar',
  unban: 'ban desbanear desban perdonar sacar saca sacal quitar levantar remove',
  announcement: 'anunciar anuncios destacado highlighted',
  mod: 'moderador moderator',
  unmod: 'mod moderador moderator sacar quitar saca sacal remove',
  slow: 'activar prender poner turn lento slowmode',
  'slow-off': 'lento slowmode sacar quitar apagar desactivar',
  'followers-only': 'activar prender poner turn seguidores',
  'followers-only-off': 'seguidores sacar quitar apagar desactivar',
  'subs-only': 'activar prender poner turn suscriptores subscribers',
  'subs-only-off': 'suscriptores subscribers sacar quitar apagar desactivar',
  'emotes-only': 'activar prender poner turn emojis emoticones',
  'emotes-only-off': 'emojis emoticones sacar quitar apagar desactivar',
  shield: 'activar prender poner turn escudo proteccion',
  'shield-off': 'escudo proteccion sacar quitar apagar desactivar',
  'clear-chat': 'limpiar limpie vaciar vacie borrar borre',
  warn: 'advertencia warning',
  'block-term': 'palabra palabras bloquear prohibida word',
  raid: 'raidear',
  'cancel-raid': 'raidear',
  commercial: 'publicidad anuncios ads propaganda',
  'next-ad': 'publicidad anuncios ads propaganda',
  'snooze-ad': 'publicidad anuncios ads propaganda posponer retrasar',
  poll: 'encuesta votacion vote',
  'poll-3': 'encuesta votacion tres three',
  'end-poll': 'encuesta votacion cerrar terminar finalizar close',
  prediction: 'apuesta apuestas bet',
  'lock-prediction': 'apuestas cerrar bets',
  'resolve-prediction': 'apuesta pagar ganador resolver',
  'cancel-prediction': 'apuesta devolver cancelar',
};

/** Words every request has, or that say nothing about what the command does. */
const COMMON = new Set(`
  para como quien esta este esto estan eso ese que cual con sin por las los del una uno unas unos mas muy algo alguien tambien
  comando comandos command commands that this with your you the and for from has have get who how what when any someone
  stream streams streamer streamers streaming streamear streameando cuando final canal channel chat twitch bot persona personas people usuario user cuanto cuantos cuanta cuantas hace desde hasta
  uso usa usar use uses puede puedan poder quiero queria necesito hay tiene tengo tienen sea ser ver vea diga dice decir say says show shows muestre mostrar muestra cada
`.split(/\s+/).filter(Boolean));
/** How people ask for a command. With only these around it, its name is all there is to know. */
const ASKING = new Set(`
  haceme hacer hazme haz crea crear creame creá arma armar armame pone poner poneme ponme agrega agregar agregame dame sumar suma
  make create add give want need would like please favor porfa set hola hey hello podes puedes could can new nuevo
`.split(/\s+/).filter(Boolean));
/** It asks for something a command alone is not, or for a change of the command. */
const ASKS_MORE = /\b(?:alerta?s?|overlay|obs|pantalla|screen|html|css|timers?|cada \d+|every \d+|eventos?|events?|listas?|lists?|cooldown|espera|wait|segundos|seconds|minutos|minutes|solo|solamente|only|todos|everyone|mods?|vips?|subs?|ademas|tambien|also|pero|but|despues|then|diga|digas|says?|y|and|e)\b|[\n;,]/g;
const SPANISH = /[áéíóúñ¿¡]|\b(?:un|una|que|de|el|la|los|las|para|por|con|mi|mis|del|en|quiero|haceme|hazme|crea|crear|comando|necesito|poner|pone|agrega|hace|cuanto|cuando|desde|hola)\b/i;
const ENGLISH = /\b(?:a|an|the|that|to|for|with|my|of|i|is|in|on|make|create|add|want|need|command|how|long|please|give|show|shows)\b/i;

/** A question, unless it is a polite way of asking for something. */
const QUESTION = /\?/;
const POLITE = /\b(?:podes|podrias|puedes|me (?:haces|armas|creas)|can|could|would|will) /;
/** It changes or removes a command, gives the text it must write, or wants something random: no preset does that. */
const NOT_NEW = /\b(?:azar|random|aleatori[oa])\b|\b(?:del|of|cambia\w*|borra\w*|elimina\w*|edita\w*|modifica\w*|change|delete|remove|edit|rename) (?:(?:el|the|la descripcion de|la descripcion del) )?(?:comando |command )?![a-z0-9_]|\b(?:diga|digas|explique|expliques|avise) que\b|\b(?:says?|explains?) that\b|\bborra(?:lo|melo)\b|\bdelete it\b|\b(?:diga|digas|says?|saying)\b.*[:"“«]/;

/** Where a message starts asking for another command: "!a, !b and a !c", "one to ban and another to...". */
const NEXT_PART = /\s*(?:,|;|\n)\s*(?=(?:un |una |a |otro |another )?!)|\s*(?:,|;|\n)?\s+(?:y|e|and)\s+(?=(?:(?:un|una|otro|otra|a|an|another)\s|!))/i;
/** What may be asked about a command besides what it does: its alert, who uses it, its cooldown. */
const EXTRAS = /[,;]?\s+(?:y|e|and|con|with|que|pero|but)\b[^!]{0,40}\b(?:alerta|alert|overlay|pantalla|screen)\b.*$|[,;]?\s+(?:(?:con|with|y|and) (?:(?:una|un|su|an|a|its) )?(?:alerta|alert|overlay|cooldown|espera|wait)|(?:que |y que |and )?(?:tambien |también |also )?(?:muestre|shows?) (?:una|an) (?:alerta|alert)|(?:con|with) (?:a )?\d+[ -](?:segundos|seconds?|minutos|minutes?|s) |(?:pero|but) (?:que )?(?:solo|sólo|only)\b|(?<=![a-z0-9_]+ )(?:solo|sólo|only) (?:para|for)\b).*$/is;

/** A timer, an event, or an alert, when no command is spoken of: no preset is one. */
const NOT_COMMAND = /\b(?:cada|every) (?:\d+|media|hora|half|hour)|\b(?:recorda\w*|recuerda\w*|remind)\b|\b(?:cuando|cada vez que|when|whenever) (?:me|alguien|un|una|haya|llega|empie\w*|termin\w*|someone|somebody|i|a|the)\b|\b(?:alerta|alert|overlay|obs|pantalla|screen|timer)\b/;
const SAYS_COMMAND = /!|\b(?:comandos?|commands?)\b/;

const MAX_PARTS = 4;
const MAX_MATCHES = 3;
/** Below this, the words in common are in too many presets to mean anything. */
const MIN_SCORE = 0.15;
const NAMED = /(?<![\p{L}\p{N}_!])!([a-z0-9_]+)/giu;

/** Without accents or capitals. */
export const plain = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const wordsOf = (text: string): string[] => plain(text).match(/[a-z0-9]{3,}/g) ?? [];
/** The start of each word that means something: enough for its plurals and tenses. */
const stemsOf = (text: string): Set<string> => new Set(wordsOf(text).filter((word) => !COMMON.has(word)).map((word) => word.slice(0, 5)));

interface Entry {
  id: string;
  aliases: Set<string>;
  stems: Set<string>;
  /** Those of its names and of WORDS: they say what it is, and the rest of its description may be about anything. */
  own: Set<string>;
}
let index: { entries: Entry[]; uses: Map<string, number> } | undefined;

const getIndex = () => {
  if (index) return index;
  const english = new Map(twitchPresets('en').map((preset) => [preset.id, preset]));
  const entries = twitchPresets('es').map(({ id, command }): Entry => {
    const other = english.get(id)!.command;
    const aliases = new Set([...command.aliases, ...other.aliases]);
    const own = stemsOf([...aliases, id.replace(/-/g, ' '), WORDS[id]].join(' '));
    return { id, aliases, own, stems: new Set([...own, ...stemsOf(`${command.description} ${other.description}`)]) };
  });
  const uses = new Map<string, number>();
  for (const { stems } of entries) for (const stem of stems) uses.set(stem, (uses.get(stem) ?? 0) + 1);
  index = { entries, uses };
  return index;
};

/** The language a message is written in; with no sign of any, the panel's. */
export const messageLanguage = (text: string, fallback: Language): Language => {
  if (SPANISH.test(text)) return 'es';
  return ENGLISH.test(text) ? 'en' : fallback;
};

export interface PresetMatch {
  id: string;
  /** The part of the message it was found in. */
  part: string;
  /** How much the words of that part point to it. */
  score: number;
  /** That part only names it: there is nothing to find out. */
  exact: boolean;
  /** With one for each part, the message asks for nothing else. When in doubt, it does. */
  whole: boolean;
  /** The name that part gives the command, when it is not one of its own. */
  alias?: string;
}

/** How many follow is not how long one has: the words are the same. */
const HOW_MANY_FOLLOW = /\b(?:cuant[oa]s|how many)\b.{0,20}\b(?:siguen|sigan|follow)\b/;

const matchPart = (text: string): PresetMatch[] => {
  const { entries, uses } = getIndex();
  const named = [...new Set([...text.matchAll(NAMED)].map(([, alias]) => alias.toLowerCase()))];
  const stems = stemsOf(plain(text.replace(NAMED, ' ')).replace(HOW_MANY_FOLLOW, ' seguidores ').replace(/[a-z0-9]+/g, (word) => (ASKING.has(word) ? ' ' : word)));
  const rest = wordsOf(text.replace(NAMED, ' ')).filter((word) => !COMMON.has(word) && !ASKING.has(word));
  return entries
    .map((entry) => ({
      entry,
      score: [...stems].reduce((total, stem) => total + (entry.stems.has(stem) ? 1 / uses.get(stem)! : 0), 0)
        + (named.some((alias) => entry.aliases.has(alias)) ? 2 : 0),
    }))
    .filter(({ entry, score }) => score > MIN_SCORE && (
      named.some((alias) => entry.aliases.has(alias)) || [...stems].some((stem) => entry.own.has(stem))
      || [...stems].filter((stem) => entry.stems.has(stem)).length > 1
    ))
    .sort((first, second) => second.score - first.score)
    .slice(0, MAX_MATCHES)
    .map(({ score, entry: { id, aliases, stems: own } }) => {
      const isNamed = named.some((alias) => aliases.has(alias));
      const more = plain(text.replace(NAMED, ' ')).match(ASKS_MORE) ?? [];
      return {
        id,
        part: text,
        score,
        exact: isNamed && named.length === 1 && !rest.length && !text.includes('?') && !more.length,
        whole: named.length <= 1 && more.every((word) => own.has(word.slice(0, 5))),
        ...(named.length === 1 && !isNamed ? { alias: named[0] } : {}),
      };
    });
};


/** The presets each part of the message may be asking for, the most likely first. */
export const matchPresets = (text: string): PresetMatch[] => {
  const simple = plain(text);
  if ((QUESTION.test(text) && !POLITE.test(simple)) || NOT_NEW.test(simple)) return [];
  if (NOT_COMMAND.test(simple) && !SAYS_COMMAND.test(simple)) return [];
  const parts = text.split(NEXT_PART).map((part) => part.trim()).filter(Boolean);
  const found = parts.slice(0, MAX_PARTS).map((part) => {
    const asked = part.replace(EXTRAS, '').trim();
    return { whole: asked === part, matches: asked ? matchPart(asked) : [] };
  });
  // A part that no preset does, or something else about one, is for the model.
  const whole = parts.length <= MAX_PARTS && found.every((part) => part.whole && part.matches.length);
  return found.flatMap(({ matches }) => matches).map((match) => ({ ...match, whole: whole && match.whole }));
};

/** The texts of the panel in a language (i18n.getFixedT). */
type Texts = (language: Language) => (
  key: 'aiHelper.preset.ready' | 'aiHelper.preset.saved' | 'twitchPresets.needsBotMod' | 'twitchPresets.needsNewLogin',
  values?: { name: string; description?: string },
) => string;

/** The presets to send with a message, in its language and fitted to the commands the channel has. */
export const presetsFor = (text: string, matches: PresetMatch[], stored: Command[], panelLanguage: Language, texts: Texts): AiHelperPreset[] => {
  const language = messageLanguage(text, panelLanguage);
  const t = texts(language);
  return matches.flatMap(({ alias, ...match }) => {
    const preset = twitchPreset(language, match.id);
    const { command, subcommands, needsBotMod, needsNewLogin } = fitSubcommands({
      ...preset, command: { ...preset.command, aliases: alias ? [alias] : preset.command.aliases },
    }, stored);
    const name = command.aliases[0]!;
    const owner = stored.find(({ aliases }) => aliases.includes(name));
    const saved = !!owner && isSameDefinition(owner.definition, command.definition);
    // Asked for something more about a name the channel has: it is theirs they talk about.
    if (owner && !saved && !match.whole) return [];
    return [{
      ...match,
      command,
      subcommands,
      saved,
      note: [
        t(saved ? 'aiHelper.preset.saved' : 'aiHelper.preset.ready', { name: `!${name}`, description: command.description }),
        ...(needsBotMod ? [t('twitchPresets.needsBotMod')] : []),
        ...(needsNewLogin ? [t('twitchPresets.needsNewLogin')] : []),
      ].join('\n\n'),
    }];
  });
};
