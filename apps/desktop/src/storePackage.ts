import path from 'node:path';

/**
 * The Microsoft Store package (an AppX/MSIX, `process.windowsStore`). Windows redirects what a packaged app writes
 * under %APPDATA% to the package's own folder, %LOCALAPPDATA%\Packages\<family>\LocalCache\Roaming, and only the
 * package's processes see that redirection: Explorer would open an empty %APPDATA%\RungeBot. So the Store app keeps its
 * data in the real folder, which every program sees the same. Uninstalling the package removes it.
 */

/**
 * A package full name, the folder Windows installs the package in (WindowsApps\<full name>):
 * `<name>_<version>_<architecture>_<resource id>_<publisher id>`. A package name has no underscores.
 */
const PACKAGE_FULL_NAME = /^([A-Za-z0-9.-]+)_\d+\.\d+\.\d+\.\d+_[A-Za-z0-9]+_[A-Za-z0-9.~-]*_([a-z0-9]{13})$/;

/** The package family name (`<name>_<publisher id>`) from the path of a program inside the package, if it is one. */
export const packageFamilyName = (executable: string): string | undefined => {
  for (const segment of executable.split(/[\\/]/).reverse()) {
    const match = PACKAGE_FULL_NAME.exec(segment);
    if (match) return `${match[1]}_${match[2]}`;
  }
  return undefined;
};

/**
 * Where the Store app keeps its data: the folder its writes to %APPDATA%\<app folder> would be redirected to. Undefined
 * when the executable is not in a package folder: the app then keeps Electron's default (redirected) folder.
 */
export const storeDataDir = (executable: string, localAppData: string | undefined, appFolder: string): string | undefined => {
  const family = packageFamilyName(executable);
  if (!family || !localAppData) return undefined;
  return path.win32.join(localAppData, 'Packages', family, 'LocalCache', 'Roaming', appFolder);
};

/** The Windows settings page that turns the package's startup task on and off (the app cannot read or change it). */
export const STARTUP_SETTINGS_URL = 'ms-settings:startupapps';
