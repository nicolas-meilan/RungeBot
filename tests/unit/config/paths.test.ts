import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterEach, describe, expect, it, vi } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '../../..');

const loadPaths = async () => {
  vi.resetModules();
  return import('@runge-bot/config/paths');
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('paths', () => {
  it('keeps the data in the package root by default', async () => {
    const paths = await loadPaths();
    expect(paths.getDataDir()).toBe(REPO_ROOT);
    expect(paths.getDatabasePath()).toBe(path.join(REPO_ROOT, 'database.db'));
    expect(paths.getBackupDir()).toBe(path.join(REPO_ROOT, 'backup'));
  });

  it('uses DATA_DIR, not the current directory', async () => {
    const dataDir = path.join(os.tmpdir(), 'rungebot-data');
    vi.stubEnv('DATA_DIR', dataDir);
    vi.spyOn(process, 'cwd').mockReturnValue(os.tmpdir());
    const paths = await loadPaths();
    expect(paths.getDatabasePath()).toBe(path.join(dataDir, 'database.db'));
    expect(paths.getBackupDir()).toBe(path.join(dataDir, 'backup'));
  });

  it('resolves a relative DATA_DIR from the package root', async () => {
    vi.stubEnv('DATA_DIR', 'local-data');
    vi.spyOn(process, 'cwd').mockReturnValue(os.tmpdir());
    const paths = await loadPaths();
    expect(paths.getDataDir()).toBe(path.join(REPO_ROOT, 'local-data'));
  });

  it('resolves the shipped assets from the package root, wherever the process runs', async () => {
    vi.spyOn(process, 'cwd').mockReturnValue(os.tmpdir());
    const paths = await loadPaths();
    for (const asset of [['data', 'command-permissions.json'], ['package.json']]) {
      const file = paths.getAssetPath(...asset);
      expect(file).toBe(path.join(REPO_ROOT, ...asset));
      expect(fs.existsSync(file)).toBe(true);
    }
  });

  it('serves the OBS runtime from its own app build', async () => {
    const paths = await loadPaths();
    expect(paths.getOverlayAppDir()).toBe(path.join(REPO_ROOT, 'apps', 'overlay', 'dist'));
  });
});
