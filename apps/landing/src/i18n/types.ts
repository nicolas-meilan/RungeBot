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

/** Every text of the site; es.ts has the same shape as en.ts. */
export interface Messages {
  meta: {
    title: string;
    description: string;
  };
  header: {
    home: string;
    language: string;
    github: string;
  };
  footer: {
    license: string;
    contact: string;
    privacy: string;
    terms: string;
    notAffiliated: string;
  };
  home: {
    title: string;
    lead: string;
    releases: string;
  };
  privacy: TextPage;
  terms: TextPage;
}
