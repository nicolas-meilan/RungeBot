import i18n from '../i18n';
import type { en } from '../i18n/en';

type KnownError = keyof typeof en.errors.known;

/**
 * The server's messages about commands, reactions, events, timers, lists, music, giveaways, and Twitch logins that the panel says in the person's
 * language: the named groups fill the translation. A test checks that each one is still a message of the server.
 */
export const KNOWN_SERVER_ERRORS: ReadonlyArray<readonly [RegExp, KnownError]> = [
  [/^(?<name>\S+) already belongs to a command\.$/, 'aliasTaken'],
  [/^The alias "(?<name>.*)" is not valid\.$/, 'aliasInvalid'],
  [/^Give unique command aliases\.$/, 'aliasesRepeated'],
  [/^(?<name>\S+) is reserved for a built-in command\.$/, 'aliasReserved'],
  [/^The response cannot be empty\.$/, 'responseEmpty'],
  [/^Command template is too long\.$/, 'responseTooLong'],
  [/^Command cooldown must be whole seconds from 1 to (?<max>\d+)\.$/, 'commandCooldown'],
  [/^Command argument separator must be a single space or symbol\.$/, 'separatorInvalid'],
  [/^Command argument separators require at least two arguments\.$/, 'separatorNeedsArguments'],
  [/^Command optional arguments must be unique lowercase argument names\.$/, 'optionalArguments'],
  [/^Endpoint requires a valid HTTPS URL\.$/, 'requestUrl'],
  [/^Endpoints only support public HTTPS URLs\.$/, 'requestUrl'],
  [/^Command request requires an error template of up to (?<max>\d+) characters\.$/, 'requestError'],
  [/^Default values must be text\.$/, 'defaultText'],
  [/^Default values must have between 1 and (?<max>\d+) characters\.$/, 'defaultLength'],
  [/^Add at least one default value\.$/, 'defaultMissing'],
  [/^The default value field is not valid\.$/, 'defaultField'],
  [/^The lookup key must have between 1 and (?<max>\d+) characters\.$/, 'defaultLookup'],
  [/^(?<name>\S+) can only be used from the chat\.$/, 'chatOnly'],
  [/^Write command references as \{command=\(!alias arguments\)\}\.$/, 'commandCall'],
  [/^The event name must have between 1 and (?<max>\d+) characters\.$/, 'eventName'],
  [/^The (?:event|timer|reaction) action must have between 1 and (?<max>\d+) characters\.$/, 'actionLength'],
  [/^The (?:event|timer|reaction) description cannot be longer than (?<max>\d+) characters\.$/, 'descriptionLength'],
  [/^The timer name must have between 1 and (?<max>\d+) letters, numbers, or underscores\.$/, 'timerName'],
  [/^The timer minutes must be a whole number between 1 and (?<max>\d+)\.$/, 'timerMinutes'],
  [/^A reaction needs between 1 and (?<max>\d+) phrases\.$/, 'phraseCount'],
  [/^Each phrase must have between 1 and (?<max>\d+) characters\.$/, 'phraseLength'],
  [/^The phrase "(?<name>.*)" is repeated\.$/, 'phraseRepeated'],
  [/^The phrase "(?<name>.*)" already belongs to another reaction\.$/, 'phraseTaken'],
  [/^"(?<name>.*)" is written like a command: remove the symbol at the start\.$/, 'phraseCommand'],
  [/^The reaction wait must be whole seconds between \d+ and (?<max>\d+)\.$/, 'reactionWait'],
  [/^The list name must have between 1 and (?<max>\d+) characters\.$/, 'listNameLength'],
  [/^The list name "(?<name>.*)" is not valid: use only letters \(a-z\), numbers, and _\.$/, 'listName'],
  [/^That list name is reserved\.$/, 'listNameReserved'],
  [/^The expiration must be a whole number of minutes between 1 and (?<max>\d+)\.$/, 'listExpiration'],
  [/^The list "(?<name>.*)" is off and does not accept items\.$/, 'listClosed'],
  [/^The item is already in the list\.$/, 'itemTaken'],
  [/^"(?<name>.*)" is a reserved property: the bot sets it to the time the item was added\.$/, 'itemReserved'],
  [/^The "key" property of an item cannot be changed\.$/, 'itemKey'],
  [/^(?:Command|Reaction|Event|Timer|List|Item|Overlay alert) (?<name>.+?) (?:was )?not found\.$/, 'notFound'],
  [/^Twitch did not authorize the (?:panel login|login of \S+): .+\.$/, 'loginNotAuthorized'],
  [/^This login is unknown or expired\. Start it again\.$/, 'loginExpired'],
  [/^Twitch authorized "[^"]*", not "(?<name>[^"]*)"\. Log in to Twitch as .+ and try again\.$/, 'loginWrongAccount'],
  [/^The (?:panel login|login of \S+|login) did not grant: .+\.$/, 'loginPermissions'],
  [/^Twitch did not say which channels you moderate\. Try again\.$/, 'loginModeratedChannels'],
  [/^Twitch did not give a login code\. Try again\.$/, 'loginCodeUnavailable'],
  [/^!(?<name>\S+) is a music command\. Use another name, or turn it off in Music\.$/, 'musicName'],
  [/^A command of the channel is called (?<name>\S+)\. Rename it to turn (?:the music|this one) on\.$/, 'musicTaken'],
  [/^Only YouTube links of a video work\.$/, 'musicLink'],
  [/^Write the name of a song or a YouTube link after the command\.$/, 'musicSong'],
  [/^That video does not exist\.$/, 'musicNotFound'],
  [/^That video cannot be played outside YouTube\.$/, 'musicNotEmbeddable'],
  [/^YouTube is not answering\. Try again in a moment\.$/, 'musicUnavailable'],
  [/^Too many searches in a minute\. Try again in a moment, or use a YouTube link\.$/, 'musicSearchBusy'],
  [/^The search is not working now\. Use a YouTube link\.$/, 'musicSearchDown'],
  [/^That playlist is private, empty, or does not exist\.$/, 'musicPlaylistMissing'],
  [/^YouTube does not let that playlist be read outside its site\.$/, 'musicPlaylistBlocked'],
  [/^No song was found with that name\.$/, 'musicNoResults'],
  [/^That is not an API key\.$/, 'musicKeyInvalid'],
  [/^The queue is full\.$/, 'musicQueueFull'],
  [/^"(?<name>.*)" is already in the queue\.$/, 'musicQueued'],
  [/^"(?<name>.*)" is already in the playlist\.$/, 'musicSaved'],
  [/^A playlist has at most (?<max>\d+) songs\.$/, 'musicPlaylistFull'],
  [/^The music is off\.$/, 'musicOff'],
  [/^There is no previous song\.$/, 'musicNoPrevious'],
  [/^That song is no longer (?:in the queue|waiting|in the playlist)\.$/, 'musicGone'],
  [/^The video must be at least (?<max>\d+) x \d+\.$/, 'musicVideoSize'],
  [/^The video must fit inside the canvas\.$/, 'musicVideoOutside'],
  [/^!(?<name>\S+) is the command to join the current giveaway\. Use another name, or finish the giveaway first\.$/, 'giveawayName'],
  [/^!(?<name>\S+) is already a command of the channel\. Use another name to join\.$/, 'giveawayCommandTaken'],
  [/^!(?<name>\S+) is a command of the bot\. Use another name to join\.$/, 'giveawayCommandBuiltin'],
  [/^!(?<name>\S+) is a music command\. Use another name to join\.$/, 'giveawayCommandMusic'],
  [/^The command to join only has letters without accents, numbers, and underscores\.$/, 'giveawayCommandInvalid'],
  [/^The command to join has at most (?<max>\d+) characters\.$/, 'giveawayCommandLength'],
  [/^Write what the giveaway is for\.$/, 'giveawayPrize'],
  [/^The prize has at most (?<max>\d+) characters\.$/, 'giveawayPrizeLength'],
  [/^Another giveaway goes on\. Finish it first\.$/, 'giveawayAnother'],
  [/^(?:The giveaway already moved on|There is no giveaway)\.$/, 'giveawayMoved'],
  [/^Nobody joined yet\.$/, 'giveawayNobody'],
  [/^Nobody is left for a rematch\.$/, 'giveawayNobodyLeft'],
  [/^That person is no longer in the giveaway\.$/, 'giveawayPersonGone'],
  [/^That battle is no longer available\. Choose another\.$/, 'giveawayBattleGone'],
  [/^The longest song goes from \d+ seconds to 24 hours\.$/, 'musicDuration'],
];

/** The message in the person's language when it is a known one; otherwise, as the server wrote it. */
export const translateServerError = (message: string): string => {
  for (const [pattern, key] of KNOWN_SERVER_ERRORS) {
    const match = pattern.exec(message);
    if (match) return i18n.t(`errors.known.${key}`, { name: match.groups?.name ?? '', max: match.groups?.max ?? '' });
  }
  return message;
};
