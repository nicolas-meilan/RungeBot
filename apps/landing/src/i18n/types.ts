/** A section of a long text page (privacy, terms): paragraphs, then an optional list. */
export interface TextSection {
  title: string;
  paragraphs: readonly string[];
  items?: readonly string[];
}

export interface TextPage {
  title: string;
  description: string;
  updated: string;
  intro: string;
  sections: readonly TextSection[];
}

/** A feature of the home: title, text, and optional bullet points. */
export interface Feature {
  title: string;
  text: string;
  ticks?: readonly string[];
  /** The text of its link to the guide. */
  guide?: string;
}

/** A point with a bold lead-in ("Encrypted logins.") and the rest of the sentence. */
export interface Point {
  lead: string;
  text: string;
}

/** How a tool compares on one row of the comparison: it has it, it does not, or only in part. */
export type Support = 'yes' | 'no' | 'limited';

/** The guide's pages that compare RungeBot with other bots. */
export type ComparisonPage = 'nightbot-alternative' | 'streamelements-streamlabs-alternative' | 'streamerbot-alternative' | 'best-twitch-bots';

/** A row of the comparison: what is compared (with an optional highlighted ending and a smaller line) and how the others do. */
export interface CompareRow {
  label: string;
  highlight?: string;
  detail?: string;
  bots: Support;
  alerts: Support;
}

/** Every text of the site; es.ts has the same shape as en.ts. */
export interface Messages {
  meta: {
    title: string;
    description: string;
    imageAlt: string;
  };
  header: {
    home: string;
    language: string;
    github: string;
    discord: string;
    sections: string;
    menu: string;
  };
  footer: {
    license: string;
    contact: string;
    privacy: string;
    terms: string;
    notAffiliated: string;
    madeIn: string;
    comparisons: string;
    picker: string;
  };
  home: {
    nav: {
      features: string;
      recipes: string;
      compare: string;
      data: string;
      faq: string;
      donate: string;
      download: string;
      guide: string;
    };
    soon: string;
    soonShort: string;
    available: string;
    download: {
      macLabel: string;
      linuxLabel: string;
      version: string;
      portable: string;
      appImage: string;
      linuxRequirements: string;
      all: string;
      unsupported: string;
      mobile: string;
      smartScreen: string;
      smartScreenLink: string;
      winget: string;
      /** The Store's line in the button, instead of the requirements. */
      storeRequirements: string;
      /** The link to GitHub's installer in the version line, when the button opens the Store. */
      installer: string;
    };
    hero: {
      kicker: string;
      title: string;
      titleShine: string;
      lead: string;
      download: string;
      requirements: string;
      web: string;
      guide: string;
      stageLabel: string;
      /** The title of the window of the AI. */
      ai: string;
      /** The stream window that shows the battle: its title and its live badge. */
      stream: string;
      live: string;
    };
    features: {
      title: string;
      lead: string;
      commands: Feature;
      events: Feature & { follow: string; sub: string; raid: string };
      botName: Feature & { weather: string; join: string; joined: string; caption: string };
      lists: Feature & { playing: string };
      discord: Feature & { channel: string; live: string; summary: string; summaryAlt: string };
      /** The panel's form of a new giveaway and what the bot says in chat, word for word (a test keeps them equal). */
      giveaways: Feature & {
        page: string;
        prizeLabel: string;
        prize: string;
        commandLabel: string;
        command: string;
        cry: string;
        cryHint: string;
        open: string;
        opened: string;
        fight: string;
      };
      /** What someone types in chat, and the panel's Music page with its words (a test keeps them equal) and songs that do not exist. */
      music: Feature & {
        ask: string;
        page: string;
        fromPlaylist: string;
        /** With {name}. */
        requestedBy: string;
        queueTitle: string;
        playlistTitle: string;
        videoHere: string;
        playlist: readonly [string, string, string];
        requests: readonly [string, string, string, string];
      };
      /** subAlert: the panel's base subscription alert (a test keeps it equal). */
      overlay: Feature & { subAlert: string };
      /** The panel's assistant: what the streamer asks, and what it answers with the command it made. */
      aiHelper: Feature & { ask: string; done: string; askAlert: string; doneAlert: string };
      ai: Feature & { connected: string; url: string; apiKey: string; model: string };
    };
    compare: {
      kicker: string;
      title: string;
      lead: string;
      caption: string;
      columns: { feature: string; us: string; bots: string; alerts: string };
      support: Record<Support, string>;
      rows: readonly CompareRow[];
      note: string;
      /** About the bots that run on the streamer's computer, which the table leaves out. */
      desktopBots: string;
      /** The guide's comparisons, by page; more introduces them. */
      more: string;
      pages: Record<ComparisonPage, string>;
      download: string;
      guide: string;
    };
    recipes: {
      title: string;
      lead: string;
      all: string;
      /** id: the recipe's in the guide (docs/recipes/<id>). */
      items: readonly { id: string; tag: string; title: string; text: string }[];
    };
    upcoming: {
      kicker: string;
      title: string;
      lead: string;
      web: string;
      webText: string;
      webBar: string;
      webPoints: readonly string[];
      mac: string;
      star: string;
    };
    data: {
      title: string;
      lead: string;
      points: readonly Point[];
    };
    steps: {
      title: string;
      items: readonly Feature[];
    };
    faq: {
      kicker: string;
      title: string;
      titleShine: string;
      lead: string;
      help: { title: string; text: string; guide: string; discord: string; ask: string };
      items: readonly { question: string; answer: string; id?: string }[];
    };
    cta: {
      title: string;
      titleShine: string;
      text: string;
    };
    donate: {
      title: string;
      text: string;
      payPalText: string;
      payPalButton: string;
      mercadoPagoText: string;
      copy: string;
      copied: string;
    };
  };
  /** The battle giveaway that plays on the site, from a pasted list of names. */
  picker: {
    /** The <title>, before the site's name, and the meta description: what people search for. */
    seoTitle: string;
    description: string;
    title: string;
    lead: string;
    namesLabel: string;
    namesPlaceholder: string;
    /** With {count}. */
    count: string;
    countOne: string;
    privacy: string;
    battleLabel: string;
    previous: string;
    next: string;
    fight: string;
    needTwo: string;
    /** The line by the form about the app. */
    stream: string;
    streamLink: string;
    back: string;
    again: string;
    sound: string;
    mute: string;
    rotate: string;
    /** With {name}. */
    won: string;
    ctaTitle: string;
    ctaText: string;
    appTitle: string;
    appPoints: readonly Point[];
    appGuide: string;
    /** The link to this page from the giveaways of the home. */
    tryIt: string;
    how: string;
  };
  notFound: {
    title: string;
    text: string;
  };
  privacy: TextPage;
  terms: TextPage;
}
