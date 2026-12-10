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

  it('reads the shipped assets from ASSETS_DIR, keeping the data in its own folder', async () => {
    const assetsDir = path.join(os.tmpdir(), 'rungebot-assets');
    vi.stubEnv('ASSETS_DIR', assetsDir);
    vi.spyOn(process, 'cwd').mockReturnValue(os.tmpdir());
    const paths = await loadPaths();
    expect(paths.getAssetsDir()).toBe(assetsDir);
    expect(paths.getAssetPath('data', 'command-permissions.json')).toBe(path.join(assetsDir, 'data', 'command-permissions.json'));
    expect(paths.getPanelDir()).toBe(path.join(assetsDir, 'apps', 'web', 'dist'));
    expect(paths.getOverlayAppDir()).toBe(path.join(assetsDir, 'apps', 'overlay', 'dist'));
    expect(paths.getDataDir()).toBe(REPO_ROOT);
  });

  it('resolves a relative ASSETS_DIR from the package root', async () => {
    vi.stubEnv('ASSETS_DIR', 'packaged');
    vi.spyOn(process, 'cwd').mockReturnValue(os.tmpdir());
    const paths = await loadPaths();
    expect(paths.getAssetsDir()).toBe(path.join(REPO_ROOT, 'packaged'));
  });

  it('logs to the console only without LOG_FILE', async () => {
    const paths = await loadPaths();
    expect(paths.getLogFile()).toBeUndefined();
  });

  it('resolves a relative LOG_FILE from the data folder', async () => {
    const dataDir = path.join(os.tmpdir(), 'rungebot-data');
    vi.stubEnv('DATA_DIR', dataDir);
    vi.stubEnv('LOG_FILE', path.join('logs', 'rungebot.log'));
    const paths = await loadPaths();
    expect(paths.getLogFile()).toBe(path.join(dataDir, 'logs', 'rungebot.log'));
  });
});
