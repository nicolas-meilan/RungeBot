import { describe, expect, it } from 'vitest';
import { assetKind, summarizeDownloads } from '../../../scripts/release-downloads.mjs';

describe('release downloads', () => {
  it('tells each release file by its electron-builder name', () => {
    expect(assetKind('RungeBot-Setup-0.1.0.exe')).toBe('windows-setup');
    expect(assetKind('RungeBot-Portable-0.1.0.exe')).toBe('windows-portable');
    expect(assetKind('RungeBot-0.1.0-arm64.dmg')).toBe('macos');
    expect(assetKind('RungeBot-0.1.0.AppImage')).toBe('linux-appimage');
    expect(assetKind('rungebot_0.1.0_amd64.deb')).toBe('linux-deb');
    expect(assetKind('latest.yml')).toBe('update-check');
    expect(assetKind('latest-mac.yml')).toBe('update-check');
    expect(assetKind('RungeBot-Setup-0.1.0.exe.blockmap')).toBe('update-download');
    expect(assetKind('SHA256SUMS-windows.txt')).toBe('checksums');
    expect(assetKind('notes.txt')).toBe('other');
  });

  it('lists each release\'s files and adds them up by kind', () => {
    const summary = summarizeDownloads([
      {
        tag_name: 'v0.2.0', published_at: '2026-12-20T10:00:00Z', prerelease: false,
        assets: [{ name: 'RungeBot-Setup-0.2.0.exe', download_count: 10 }, { name: 'latest.yml', download_count: 300 }],
      },
      {
        tag_name: 'v0.1.0-beta.1', published_at: '2026-12-12T10:00:00Z', prerelease: true,
        assets: [{ name: 'RungeBot-Setup-0.1.0-beta.1.exe', download_count: 4 }, { name: 'RungeBot-Portable-0.1.0-beta.1.exe', download_count: 2 }],
      },
      { tag_name: 'v0.0.1', published_at: null },
    ]);
    expect(summary.totals).toEqual({ 'windows-setup': 14, 'update-check': 300, 'windows-portable': 2 });
    expect(summary.releases[1]).toEqual({
      tag: 'v0.1.0-beta.1',
      publishedAt: '2026-12-12T10:00:00Z',
      prerelease: true,
      assets: [
        { name: 'RungeBot-Setup-0.1.0-beta.1.exe', kind: 'windows-setup', downloads: 4 },
        { name: 'RungeBot-Portable-0.1.0-beta.1.exe', kind: 'windows-portable', downloads: 2 },
      ],
    });
    expect(summary.releases[2].assets).toEqual([]);
  });
});
