export type AssetKind = 'windows-setup' | 'windows-portable' | 'macos' | 'linux-appimage' | 'linux-deb' | 'update-check' | 'update-download' | 'checksums' | 'other';

export interface GitHubRelease {
  tag_name: string;
  published_at: string | null;
  prerelease?: boolean;
  assets?: { name: string; download_count: number }[];
}

export interface DownloadSummary {
  releases: {
    tag: string;
    publishedAt: string | null;
    prerelease: boolean;
    assets: { name: string; kind: AssetKind; downloads: number }[];
  }[];
  totals: Partial<Record<AssetKind, number>>;
}

export declare const assetKind: (name: string) => AssetKind;

export declare const summarizeDownloads: (releases: readonly GitHubRelease[]) => DownloadSummary;
