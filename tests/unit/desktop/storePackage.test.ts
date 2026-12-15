import { describe, expect, it } from 'vitest';
import { packageFamilyName, storeDataDir } from '../../../apps/desktop/src/storePackage';

const executable = 'C:\\Program Files\\WindowsApps\\12345Publisher.RungeBot_0.2.6.0_x64__8wekyb3d8bbwe\\app\\RungeBot.exe';

describe('the Microsoft Store package', () => {
  it('reads the package family name from the folder the package is installed in', () => {
    expect(packageFamilyName(executable)).toBe('12345Publisher.RungeBot_8wekyb3d8bbwe');
    expect(packageFamilyName('C:/Program Files/WindowsApps/Runge-Bot_1.2.3.0_neutral_~_abcdefghijklm/RungeBot.exe'))
      .toBe('Runge-Bot_abcdefghijklm');
  });

  it('finds no package outside a package folder', () => {
    expect(packageFamilyName('C:\\Users\\me\\AppData\\Local\\Programs\\RungeBot\\RungeBot.exe')).toBeUndefined();
    expect(packageFamilyName('C:\\Apps\\RungeBot_1.0_x64__8wekyb3d8bbwe\\RungeBot.exe')).toBeUndefined();
  });

  it('keeps the data where Windows redirects the package\'s %APPDATA%, which every program sees', () => {
    expect(storeDataDir(executable, 'C:\\Users\\me\\AppData\\Local', 'RungeBot'))
      .toBe('C:\\Users\\me\\AppData\\Local\\Packages\\12345Publisher.RungeBot_8wekyb3d8bbwe\\LocalCache\\Roaming\\RungeBot');
  });

  it('leaves the default folder without a package or %LOCALAPPDATA%', () => {
    expect(storeDataDir('C:\\RungeBot\\RungeBot.exe', 'C:\\Users\\me\\AppData\\Local', 'RungeBot')).toBeUndefined();
    expect(storeDataDir(executable, undefined, 'RungeBot')).toBeUndefined();
  });
});
