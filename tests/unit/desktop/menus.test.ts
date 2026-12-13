import type { MenuItemConstructorOptions } from 'electron';
import { describe, expect, it, vi } from 'vitest';
import { buildAppMenu, buildTrayMenu, trayTooltip, type TrayActions, type TrayState } from '../../../apps/desktop/src/menus';
import { getMessages } from '../../../apps/desktop/src/messages';

const texts = getMessages('es-AR');

const actions = (): TrayActions => ({
  openPanel: vi.fn(),
  copyOverlayUrl: vi.fn(),
  restartBot: vi.fn(),
  setAutoStart: vi.fn(),
  openStartupSettings: vi.fn(),
  quit: vi.fn(),
  installUpdate: vi.fn(),
  cancelUpdate: vi.fn(),
  help: {
    openDataFolder: vi.fn(),
    openLogs: vi.fn(),
    backupNow: vi.fn(),
    saveRecoveryKey: vi.fn(),
    importRecoveryKey: vi.fn(),
    openWebsite: vi.fn(),
    openTerms: vi.fn(),
    openPrivacy: vi.fn(),
    openAbout: vi.fn(),
  },
});

const state = (changes: Partial<TrayState> = {}): TrayState => ({
  status: 'running', notices: [], overlayUrls: [], autoStart: false, autoStartMode: 'switch', update: { status: 'none' }, ...changes,
});

const item = (menu: MenuItemConstructorOptions[], label: string) => {
  const found = menu.find((entry) => entry.label === label);
  if (!found) throw new Error(`No item ${label}`);
  return found;
};

const click = (entry: MenuItemConstructorOptions, checked = false) => {
  (entry.click as (item: { checked: boolean }) => void)({ checked });
};

describe('buildTrayMenu', () => {
  it('offers a newer release after the status, and follows its download', () => {
    const releaseUrl = 'https://github.com/nicolas-meilan/RungeBot/releases/tag/v1.2.0';
    const labels = (update: TrayState['update']) => buildTrayMenu(state({ update }), texts, actions()).slice(1, 3).map(({ label }) => label);
    expect(buildTrayMenu(state(), texts, actions())[1]).toEqual({ type: 'separator' });

    const available = actions();
    click(item(buildTrayMenu(state({ update: { status: 'available', version: '1.2.0', releaseUrl, canInstall: true } }), texts, available), 'Actualizar a 1.2.0 y reiniciar'));
    expect(available.installUpdate).toHaveBeenCalled();
    expect(labels({ status: 'available', version: '1.2.0', releaseUrl, canInstall: false })[0]).toBe('Descargar 1.2.0…');

    const downloading = actions();
    const menu = buildTrayMenu(state({ update: { status: 'downloading', version: '1.2.0', releaseUrl, percent: 40 } }), texts, downloading);
    expect(item(menu, 'Descargando 1.2.0… 40%').enabled).toBe(false);
    click(item(menu, 'Cancelar la descarga'));
    expect(downloading.cancelUpdate).toHaveBeenCalled();

    expect(labels({ status: 'installing', version: '1.2.0', releaseUrl })[0]).toBe('Instalando 1.2.0…');
    expect(labels({ status: 'failed', version: '1.2.0', releaseUrl, message: 'x' })[0]).toBe('Reintentar la actualización a 1.2.0');
  });

  it('shows the status and the problems first', () => {
    const menu = buildTrayMenu(state({ notices: [{ kind: 'login-expired', account: 'botty' }] }), texts, actions());
    expect(menu.slice(0, 2)).toEqual([
      { label: 'Corriendo, con problemas', enabled: false },
      { label: 'botty: vuelve a iniciar sesión', enabled: false },
    ]);
    expect(trayTooltip(state(), texts)).toBe('RungeBot: Corriendo');
    expect(buildTrayMenu(state({ status: 'starting' }), texts, actions())[0].label).toBe('Iniciando…');
  });

  it('copies the overlay URL directly with one channel, and from a submenu with several', () => {
    const one = actions();
    click(item(buildTrayMenu(state({ overlayUrls: [{ channel: 'uno', url: 'u1' }] }), texts, one), 'Copiar URL del overlay'));
    expect(one.copyOverlayUrl).toHaveBeenCalledWith('u1');

    const many = actions();
    const overlay = item(buildTrayMenu(state({ overlayUrls: [{ channel: 'uno', url: 'u1' }, { channel: 'dos', url: 'u2' }] }), texts, many), 'Copiar URL del overlay');
    const submenu = overlay.submenu as MenuItemConstructorOptions[];
    expect(submenu.map(({ label }) => label)).toEqual(['uno', 'dos']);
    click(submenu[1]);
    expect(many.copyOverlayUrl).toHaveBeenCalledWith('u2');
  });

  it('disables the overlay URL and the restart while the server does not run', () => {
    const menu = buildTrayMenu(state({ status: 'starting', overlayUrls: [{ channel: 'uno', url: 'u1' }] }), texts, actions());
    expect(item(menu, 'Copiar URL del overlay').enabled).toBe(false);
    expect(item(menu, 'Reiniciar bot').enabled).toBe(false);
  });

  it('wires every action', () => {
    const wired = actions();
    const menu = buildTrayMenu(state({ autoStart: true }), texts, wired);
    click(item(menu, 'Abrir panel'));
    click(item(menu, 'Reiniciar bot'));
    const autoStart = item(menu, 'Iniciar con el sistema');
    expect(autoStart).toMatchObject({ type: 'checkbox', checked: true });
    click(autoStart, false);
    click(item(menu, 'Salir'));
    const help = item(menu, 'Ayuda').submenu as MenuItemConstructorOptions[];
    for (const label of ['Abrir carpeta de datos', 'Abrir logs', 'Hacer backup ahora', 'Guardar clave de recuperación…', 'Importar clave de recuperación…', 'Sitio web de RungeBot', 'Términos de uso', 'Política de privacidad', 'Acerca de RungeBot']) {
      click(item(help, label));
    }
    expect(wired.openPanel).toHaveBeenCalledOnce();
    expect(wired.restartBot).toHaveBeenCalledOnce();
    expect(wired.setAutoStart).toHaveBeenCalledWith(false);
    expect(wired.quit).toHaveBeenCalledOnce();
    for (const action of Object.values(wired.help)) expect(action).toHaveBeenCalledOnce();
  });

  it('opens Windows\' startup settings from the Microsoft Store app instead of a checkbox', () => {
    const wired = actions();
    const menu = buildTrayMenu(state({ autoStartMode: 'settings' }), texts, wired);
    expect(menu.some((entry) => entry.label === 'Iniciar con el sistema')).toBe(false);
    const settings = item(menu, 'Iniciar con Windows…');
    expect(settings.type).toBeUndefined();
    click(settings);
    expect(wired.openStartupSettings).toHaveBeenCalledOnce();
    expect(wired.setAutoStart).not.toHaveBeenCalled();
  });
});

describe('buildAppMenu', () => {
  it('puts About and Quit in the app menu on macOS', () => {
    const help = actions().help;
    const menu = buildAppMenu('darwin', texts, help);
    expect(menu[0].label).toBe('RungeBot');
    const appItems = menu[0].submenu as MenuItemConstructorOptions[];
    click(item(appItems, 'Acerca de RungeBot'));
    expect(help.openAbout).toHaveBeenCalledOnce();
    expect(appItems).toContainEqual({ role: 'quit', label: 'Salir' });
    const helpMenu = menu.at(-1)!.submenu as MenuItemConstructorOptions[];
    expect(helpMenu.some((entry) => entry.label === 'Acerca de RungeBot')).toBe(false);
    click(item(helpMenu, 'Sitio web de RungeBot'));
    expect(help.openWebsite).toHaveBeenCalledOnce();
    click(item(helpMenu, 'Términos de uso'));
    expect(help.openTerms).toHaveBeenCalledOnce();
    click(item(helpMenu, 'Política de privacidad'));
    expect(help.openPrivacy).toHaveBeenCalledOnce();
  });

  it('puts About in Help on Windows and Linux', () => {
    const menu = buildAppMenu('win32', getMessages('en-US'), actions().help);
    expect(menu.map((entry) => entry.role ?? entry.label)).toEqual(['editMenu', 'viewMenu', 'windowMenu', 'help']);
    const helpMenu = menu.at(-1)!.submenu as MenuItemConstructorOptions[];
    expect(helpMenu.slice(-4).map(({ label }) => label)).toEqual(['RungeBot website', 'Terms of use', 'Privacy policy', 'About RungeBot']);
  });
});
