import { createContext, useContext } from 'react';
import type { MusicListening } from '@runge-bot/contracts/desktop';

/** Hearing the music in RungeBot (ListenProvider). */
export interface Listen {
  listen: (on: boolean) => Promise<void>;
  pending: boolean;
  /** The music sounds in this window, not in another one. */
  here: boolean;
  /** Where the video goes in Music; null in the other sections. */
  setSlot: (slot: HTMLElement | null) => void;
}

export const ListenContext = createContext<Listen>({ listen: async () => undefined, pending: false, here: false, setSlot: () => undefined });
export const useListen = () => useContext(ListenContext);

/** This tab plays the music: kept so it goes on after the page is loaded again. */
const LISTENING_KEY = 'runge-bot-listening';

export const readListening = (): MusicListening | undefined => {
  try {
    const { channelId, url } = JSON.parse(sessionStorage.getItem(LISTENING_KEY) ?? '') as MusicListening;
    return typeof channelId === 'string' && typeof url === 'string' && /^https?:\/\/[^/]+\/overlay\//.test(url) ? { channelId, url } : undefined;
  } catch {
    return undefined;
  }
};

export const storeListening = (listening: MusicListening | undefined): void => {
  try {
    if (listening) sessionStorage.setItem(LISTENING_KEY, JSON.stringify(listening));
    else sessionStorage.removeItem(LISTENING_KEY);
  } catch {
    // Storage off: loading the page again pauses the music.
  }
};
