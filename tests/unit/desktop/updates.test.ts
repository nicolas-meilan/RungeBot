import { describe, expect, it, vi } from 'vitest';
import type { UpdateState } from '@runge-bot/contracts/desktop';
import { ABOUT, legalPageUrl as panelLegalPageUrl } from '../../../apps/web/src/about/aboutInfo';
import { createUpdateController, HOME_URL, legalPageUrl, RELEASES_REPOSITORY, releaseUrl, type Updater } from '../../../apps/desktop/src/updates';

const RELEASE = 'https://github.com/nicolas-meilan/RungeBot/releases/tag/v1.2.0';

/** A download that reports what the test says and ends (or fails) when the test says. */
const controllableDownload = () => {
  let finish: () => void = () => undefined;
  let fail: (error: Error) => void = () => undefined;
  let progress: (percent: number) => void = () => undefined;
  const download = vi.fn((onProgress: (percent: number) => void, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
    progress = onProgress;
    finish = resolve;
    fail = reject;
    signal.addEventListener('abort', () => reject(new Error('cancelled')));
  }));
  return { download, finish: () => finish(), fail: (error: Error) => fail(error), progress: (percent: number) => progress(percent) };
};

const setup = (options: { version?: string; canInstall?: boolean; updater?: Partial<Updater>; beforeInstall?: () => Promise<void> } = {}) => {
  const changes: UpdateState[] = [];
  const updater: Updater = {
    check: vi.fn(async () => ('version' in options ? options.version : '1.2.0')),
    download: vi.fn(async () => undefined),
    install: vi.fn(),
    ...options.updater,
  };
  const beforeInstall = vi.fn(options.beforeInstall ?? (async () => undefined));
  const log = vi.fn();
  const controller = createUpdateController({
    updater,
    canInstall: options.canInstall ?? true,
    beforeInstall,
    onChange: (state) => changes.push(state),
    log,
  });
  return { controller, updater, beforeInstall, changes, log };
};

describe('createUpdateController', () => {
  it('builds the release page of a version', () => {
    expect(releaseUrl('1.2.0')).toBe(RELEASE);
  });

  it('offers a newer release', async () => {
    const { controller, changes } = setup();
    expect(controller.state()).toEqual({ status: 'none' });
    expect(await controller.check()).toEqual({ status: 'available', version: '1.2.0', releaseUrl: RELEASE, canInstall: true });
    expect(changes).toHaveLength(1);
  });

  it('stays quiet without a newer release, or when the check fails (no network, no update file yet)', async () => {
    expect(await setup({ version: undefined }).controller.check()).toEqual({ status: 'none' });
    const failing = setup({ updater: { check: async () => { throw new Error('offline'); } } });
    expect(await failing.controller.check()).toEqual({ status: 'none' });
    expect(failing.changes).toEqual([]);
    expect(failing.log).toHaveBeenCalledWith('Could not look for updates', expect.any(Error));
  });

  it('downloads, stops the server, and then installs', async () => {
    const control = controllableDownload();
    const order: string[] = [];
    const { controller, updater, changes } = setup({
      updater: { download: control.download, install: vi.fn(() => { order.push('install'); }) },
      beforeInstall: async () => { order.push('stop server'); },
    });
    await controller.check();
    const installing = controller.install();
    control.progress(10.7);
    control.progress(10.9);
    control.progress(55);
    control.finish();
    await installing;
    expect(changes.map((state) => (state.status === 'downloading' ? `downloading ${state.percent}` : state.status))).toEqual([
      'available', 'downloading 0', 'downloading 10', 'downloading 55', 'installing',
    ]);
    expect(order).toEqual(['stop server', 'install']);
    expect(updater.install).toHaveBeenCalledTimes(1);
  });

  it('cancels a download: the release stays available and nothing is installed', async () => {
    const control = controllableDownload();
    const { controller, updater, beforeInstall } = setup({ updater: { download: control.download } });
    await controller.check();
    const installing = controller.install();
    controller.cancel();
    await installing;
    expect(controller.state()).toEqual({ status: 'available', version: '1.2.0', releaseUrl: RELEASE, canInstall: true });
    expect(beforeInstall).not.toHaveBeenCalled();
    expect(updater.install).not.toHaveBeenCalled();
  });

  it('reports a failed download without touching the server, and can retry it', async () => {
    const control = controllableDownload();
    const { controller, beforeInstall } = setup({ updater: { download: control.download } });
    await controller.check();
    const first = controller.install();
    control.fail(new Error('connection reset'));
    await first;
    expect(controller.state()).toEqual({ status: 'failed', version: '1.2.0', releaseUrl: RELEASE, message: 'connection reset' });
    expect(beforeInstall).not.toHaveBeenCalled();

    const retry = controller.install();
    expect(controller.state().status).toBe('downloading');
    control.finish();
    await retry;
    expect(beforeInstall).toHaveBeenCalledTimes(1);
  });

  it('never installs what the app cannot install by itself (the portable .exe)', async () => {
    const { controller, updater } = setup({ canInstall: false });
    expect(await controller.check()).toMatchObject({ status: 'available', canInstall: false });
    await controller.install();
    expect(updater.download).not.toHaveBeenCalled();
    expect(controller.state().status).toBe('available');
  });

  it('does not download twice or check again while an update is in progress', async () => {
    const control = controllableDownload();
    const { controller, updater } = setup({ updater: { download: control.download } });
    await controller.check();
    const installing = controller.install();
    await controller.install();
    await controller.check();
    expect(control.download).toHaveBeenCalledTimes(1);
    expect(updater.check).toHaveBeenCalledTimes(1);
    control.finish();
    await installing;
  });
});

describe('project links', () => {
  it('match the About page of the panel', () => {
    expect(HOME_URL).toBe(ABOUT.homeUrl);
    expect(`https://github.com/${RELEASES_REPOSITORY}`).toBe(ABOUT.repositoryUrl);
    for (const page of ['terms', 'privacy'] as const) {
      for (const locale of ['en-US', 'es-AR', 'es']) expect(legalPageUrl(page, locale)).toBe(panelLegalPageUrl(page, locale));
    }
    expect(legalPageUrl('privacy', 'es-AR')).toBe('https://rungebot.app/es/privacy/');
  });
});
