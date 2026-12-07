import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { chooseOption, mockSession, mockStatus, renderApp, SESSION } from './helpers';

const accountLanguageKey = `runge_bot_language:${SESSION.user.id}`;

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

  it('saves the language an account picks under its public ID', async () => {
    mockSession();
    mockStatus();
    renderApp('/channels/00000000-0000-4000-8000-000000000001');
    await screen.findByRole('navigation', { name: 'Panel' });
    await chooseOption('Language', 'Español');
    expect(await screen.findByRole('link', { name: 'Comandos' })).toBeTruthy();
    expect(localStorage.getItem(accountLanguageKey)).toBe('es');
    expect(localStorage.getItem('runge_bot_language')).toBe('es');
  });

  it("applies the language the account saved before, over the browser's last one", async () => {
    localStorage.setItem('runge_bot_language', 'en');
    localStorage.setItem(accountLanguageKey, 'es');
    mockSession();
    mockStatus();
    renderApp('/channels/00000000-0000-4000-8000-000000000001');
    expect(await screen.findByRole('link', { name: 'Comandos' })).toBeTruthy();
    expect(localStorage.getItem('runge_bot_language')).toBe('es');
  });

  it('keeps the language on screen for an account that never chose one', async () => {
    mockSession();
    mockStatus();
    renderApp('/channels/00000000-0000-4000-8000-000000000001');
    await screen.findByRole('link', { name: 'Commands' });
    await waitFor(() => expect(localStorage.getItem(accountLanguageKey)).toBe('en'));
  });
});
