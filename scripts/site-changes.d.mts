export declare const RECORD_FILE: string;

export interface PagesRecord {
  pages: Record<string, { hash: string; lastmod?: string }>;
}

export declare const contentHash: (html: string) => string;

export declare const compareSite: (previous: PagesRecord | null, hashes: Record<string, string>, today: string) => {
  record: PagesRecord;
  added: string[];
  changed: string[];
  removed: string[];
};

export declare const withLastmod: (xml: string, record: PagesRecord) => string;

export declare const readPublishedRecord: (
  site: string,
  base: string,
  options?: { attempts?: number; delay?: number; request?: (url: URL, init: RequestInit) => Promise<Response> },
) => Promise<PagesRecord | null>;
