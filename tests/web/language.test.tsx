import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { chooseOption, mockSession, mockStatus, renderApp } from './helpers';

describe('language', () => {
  it('switches the login to Spanish and remembers it in this browser', async () => {
    mockSession(null);
    renderApp();
    await screen.findByRole('link', { name: 'Log in with Twitch' });
    await chooseOption('Language', 'Español');
    expect(await screen.findByRole('link', { name: 'Iniciá sesión con Twitch' })).toBeTruthy();
    expect(localStorage.getItem('runge_bot_language')).toBe('es');
    expect(document.documentElement.lang).toBe('es');
  });

  it('saves the language an account picks under its database ID', async () => {
    mockSession();
    mockStatus();
    renderApp('/channels/1');
    await screen.findByRole('navigation', { name: 'Panel' });
    await chooseOption('Language', 'Español');
    expect(await screen.findByRole('link', { name: 'Comandos' })).toBeTruthy();
    expect(localStorage.getItem('runge_bot_language:1')).toBe('es');
    expect(localStorage.getItem('runge_bot_language')).toBe('es');
  });

  it("applies the language the account saved before, over the browser's last one", async () => {
    localStorage.setItem('runge_bot_language', 'en');
    localStorage.setItem('runge_bot_language:1', 'es');
    mockSession();
    mockStatus();
    renderApp('/channels/1');
    expect(await screen.findByRole('link', { name: 'Comandos' })).toBeTruthy();
    expect(localStorage.getItem('runge_bot_language')).toBe('es');
  });

  it('keeps the language on screen for an account that never chose one', async () => {
    mockSession();
    mockStatus();
    renderApp('/channels/1');
    await screen.findByRole('link', { name: 'Commands' });
    await waitFor(() => expect(localStorage.getItem('runge_bot_language:1')).toBe('en'));
  });
});
