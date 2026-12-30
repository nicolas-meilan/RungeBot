import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { normalizeOverlayElements } from '@runge-bot/core/useCases/overlay';
import { interpolateUrl, templateContext } from '../../apps/overlay/src/template';
import {
  BASE_ALERT_EVENTS, baseAlertLayout, baseAlertMessage, baseAlertTrigger, baseAlertUrl, isBaseAlertReady,
} from '../../apps/web/src/content/overlay/baseAlerts';
import { chooseOption, findToast, mockSession, network, renderApp, writeTemplate } from './helpers';

const API = '/api/channels/00000000-0000-4000-8000-000000000001/overlay';
const PAGE = '/channels/00000000-0000-4000-8000-000000000001/overlay';
const REPLACE_WARNING = 'The current alert is replaced, with all its elements.';

interface Saved {
  trigger: { sourceType: string; eventKey: string };
  queued: boolean;
  elements: Array<{ type: string; durationSeconds: number; config: { url: string; layout: unknown } }>;
}

const mockOverlay = ({ configured = [], fails }: { configured?: string[]; fails?: string } = {}) => {
  const received: Saved[] = [];
  const stored = new Map<string, object>(configured.map((event) => [event, { enabled: true, elements: [] }]));
  network.use(
    http.get(API, () => HttpResponse.json({ url: 'http://localhost:3000/overlay/token' })),
    http.get(`${API}/settings`, () => HttpResponse.json({ width: 1920, height: 1080 })),
    http.get(`${API}/assets`, () => HttpResponse.json([])),
    http.get(`${API}/catalog`, () => HttpResponse.json([...BASE_ALERT_EVENTS, 'onstreamonline'].map((eventKey) => ({
      key: `eventsub:${eventKey}`, trigger: { sourceType: 'eventsub', eventKey }, label: eventKey,
      ...(stored.has(eventKey) ? { configured: stored.get(eventKey) } : {}),
    })))),
    http.put(`${API}/triggers`, async ({ request }) => {
      const body = await request.json() as Saved;
      if (body.trigger.eventKey === fails) return HttpResponse.json({ statusCode: 400, message: 'It did not work.' }, { status: 400 });
      received.push(body);
      const { trigger, ...configuration } = { ...body, elements: body.elements.map((element, id) => ({ ...element, id: id + 1, position: id })) };
      stored.set(trigger.eventKey, configuration);
      return HttpResponse.json({ key: `eventsub:${trigger.eventKey}`, trigger, ...configuration });
    }),
  );
  return received;
};

const openDialog = async () => {
  const button = await screen.findByRole<HTMLButtonElement>('button', { name: 'Base alerts' });
  await waitFor(() => expect(button.disabled).toBe(false));
  await userEvent.click(button);
  return screen.findByRole('dialog', { name: 'Base alerts' });
};
const NAMES = ['Follow', 'Subscription', 'Resub', 'Gifted subs', 'Bits', 'Raid'];
const checkbox = (dialog: HTMLElement, name: string) => within(dialog).getByRole<HTMLInputElement>('checkbox', { name });
const saveButton = (dialog: HTMLElement, name: string) => within(dialog).getByRole<HTMLButtonElement>('button', { name });

const skipGuide = async () => userEvent.click(await screen.findByRole('button', { name: 'Skip guide' }));

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

describe('base alert sizes', () => {
  it.each([
    [1920, 1080, { x: 480, y: 380, width: 960, height: 320 }, { x: 384, y: 108, width: 1152, height: 864 }],
    [1280, 720, { x: 320, y: 254, width: 640, height: 213 }, { x: 256, y: 72, width: 768, height: 576 }],
    [2560, 1080, { x: 740, y: 360, width: 1080, height: 360 }, { x: 704, y: 108, width: 1152, height: 864 }],
    [1080, 1920, { x: 0, y: 780, width: 1080, height: 360 }, { x: 54, y: 596, width: 972, height: 729 }],
  ])('fit %i x %i', (width, height, message, clip) => {
    expect(baseAlertLayout(width, height, false)).toEqual(message);
    expect(baseAlertLayout(width, height, true)).toEqual(clip);
  });

  it('stay centered inside any canvas the server takes', () => {
    for (const [width, height] of [[320, 240], [320, 4320], [7680, 240], [7680, 4320], [1000, 1000]] as const) {
      for (const withClip of [true, false]) {
        const box = baseAlertLayout(width, height, withClip);
        expect(Math.abs(width - box.width - 2 * box.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(height - box.height - 2 * box.y)).toBeLessThanOrEqual(1);
        expect(Math.min(box.x, box.y, box.width - 1, box.height - 1)).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe('base alert URLs', () => {
  /** The page and parameters the overlay opens for that event. */
  const opened = (template: string, data: Record<string, unknown>) => {
    const url = new URL(interpolateUrl(template, templateContext({ type: 'COMMAND_EXECUTED', value: { data } }, 'localhost'))!);
    return { page: url.origin + url.pathname, ...Object.fromEntries(url.searchParams) };
  };

  it('reach their page with the values of the event, and keep what the person wrote', () => {
    expect(opened(baseAlertUrl('onfollow', '100% & #1 + {DATA.user_name}!', false), { user_name: 'Lu&na #1' })).toEqual({
      page: 'https://rungebot.app/alert/', text: '100% & #1 + Lu&na #1!', sound: 'arcade', vol: '0.2', dur: '8',
    });
    expect(opened(baseAlertUrl('onsub', 'Hi', false), { is_gift: true })).toMatchObject({ gifted: 'true', sound: 'arcade' });
    // The gift itself always shows; an anonymous one has no name, and the page drops its comma.
    expect(opened(baseAlertUrl('ongift', baseAlertMessage('es', 'ongift'), false), { user_name: '' })).toEqual({
      page: 'https://rungebot.app/alert/', text: '🎁 ¡Gracias por regalar suscripciones, ! 💜 ¡Qué generosidad! 🎉', sound: 'arcade', vol: '0.2', dur: '8',
    });
    expect(opened(baseAlertUrl('onraid', baseAlertMessage('es', 'onraid'), true), { from_broadcaster_user_login: 'luna', from_broadcaster_user_name: 'Luna' })).toEqual({
      page: 'https://rungebot.app/clipviewer/', channel: 'luna', text: '💜 ¡Gracias por la raid, Luna! 🚀 ¡Bienvenidos todos! 🫶🎮', vol: '0.2', dur: '70',
    });
    expect(opened(baseAlertUrl('onraid', 'Hi', false), {})).toMatchObject({ page: 'https://rungebot.app/alert/', sound: 'arcade' });
  });

  it('are what the server accepts, with messages that fit the page', () => {
    for (const event of BASE_ALERT_EVENTS) {
      for (const language of ['es', 'en'] as const) {
        const message = baseAlertMessage(language, event);
        expect(message.replace(/\{[^}]+\}/g, 'x'.repeat(25)).length).toBeLessThanOrEqual(140);
        for (const withClip of [true, false]) {
          const [element] = baseAlertTrigger({ event, message, withClip, width: 1080, height: 1920 }).elements;
          expect(normalizeOverlayElements([element])).toHaveLength(1);
          expect(new URL(String(element!.config!.url)).searchParams.get('dur')).toBe(String(element!.durationSeconds));
        }
      }
    }
    expect(isBaseAlertReady('onfollow', '  ', false)).toBe(false);
    expect(isBaseAlertReady('onfollow', 'a'.repeat(2000), false)).toBe(false);
  });
});

describe('overlay first visit', () => {
  const step = (name: string) => screen.findByRole('dialog', { name });
  const guide = () => screen.queryByRole('button', { name: 'Skip guide' });

  it('guides from the base alerts to OBS and to testing one, only once', async () => {
    mockSession();
    mockOverlay();
    network.use(http.post(`${API}/preview`, () => new HttpResponse(null, { status: 204 })));
    const { unmount } = renderApp(PAGE);
    const first = await step('Choose your first alerts');
    expect(screen.queryByText('Start with the base alerts')).toBeNull();
    await userEvent.click(within(first).getByRole('button', { name: 'Choose alerts' }));
    const alerts = await step('Base alerts');
    expect(guide()).toBeNull();
    await userEvent.click(saveButton(alerts, 'Add 6 alerts'));

    await step('Take them to OBS');
    await userEvent.click(screen.getByRole('button', { name: 'Browser source' }));
    const source = await step('Browser source');
    expect(guide()).toBeNull();
    await userEvent.click(within(source).getByRole('button', { name: 'Close' }));

    await step('Try them');
    const test = screen.getByRole<HTMLButtonElement>('button', { name: 'Test alert' });
    expect(test.disabled).toBe(false);
    await userEvent.click(test);
    expect(guide()).toBeNull();

    unmount();
    renderApp(PAGE);
    await openDialog();
    expect(guide()).toBeNull();
  });

  it('comes back to the first step when the alerts are not added, and stays closed once skipped', async () => {
    mockSession();
    mockOverlay();
    const { unmount } = renderApp(PAGE);
    await userEvent.click(within(await step('Choose your first alerts')).getByRole('button', { name: 'Choose alerts' }));
    await userEvent.click(within(await step('Base alerts')).getByRole('button', { name: 'Cancel' }));
    await step('Choose your first alerts');
    await skipGuide();
    // The notice still offers them, and the page does not depend on it being wide.
    const notice = await screen.findByRole('region', { name: 'Start with the base alerts' });
    expect(screen.getByTestId('overlay-layout').contains(notice)).toBe(false);
    unmount();
    renderApp(PAGE);
    await screen.findByRole('region', { name: 'Start with the base alerts' });
    expect(guide()).toBeNull();
  });

  it.each([
    ['has an alert of its own', ['onstreamonline'], PAGE],
    ['comes from a link to an alert', [], `${PAGE}?trigger=eventsub%3Aonfollow`],
  ])('does not show to who %s', async (_, configured, page) => {
    mockSession();
    mockOverlay({ configured });
    renderApp(page);
    await screen.findByRole('region', { name: 'Start with the base alerts' });
    expect(guide()).toBeNull();
  });
});

describe('base alerts dialog', () => {
  it('adds the four alerts from the notice, which goes away', async () => {
    mockSession();
    const received = mockOverlay();
    renderApp(PAGE);
    await skipGuide();
    await userEvent.click(await screen.findByRole('button', { name: 'Choose alerts' }));
    const dialog = await screen.findByRole('dialog', { name: 'Base alerts' });
    await userEvent.click(saveButton(dialog, 'Add 6 alerts'));

    await findToast('6 alerts saved.');
    expect(received).toEqual(BASE_ALERT_EVENTS.map((event) => (
      baseAlertTrigger({ event, message: baseAlertMessage('en', event), withClip: true, width: 1920, height: 1080 })
    )));
    expect(received.every(({ queued }) => queued)).toBe(true);
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Choose alerts' })).toBeNull());
  });

  it('replaces only what was checked, after a warning', async () => {
    mockSession();
    const received = mockOverlay({ configured: ['onfollow', 'onbits'] });
    renderApp(PAGE);
    const dialog = await openDialog();
    expect(screen.queryByText('Start with the base alerts')).toBeNull();
    expect(NAMES.map((name) => checkbox(dialog, name).checked)).toEqual([false, true, true, true, false, true]);
    expect(within(dialog).queryByText(REPLACE_WARNING)).toBeNull();

    await userEvent.click(checkbox(dialog, 'Follow'));
    expect(within(dialog).getByText(REPLACE_WARNING)).toBeTruthy();
    await userEvent.click(checkbox(dialog, 'Subscription'));
    await userEvent.click(checkbox(dialog, 'Resub'));
    await userEvent.click(checkbox(dialog, 'Gifted subs'));
    await userEvent.click(checkbox(dialog, 'With a clip of theirs'));
    await userEvent.click(saveButton(dialog, 'Add 1 and replace 1'));
    await findToast('2 alerts saved.');
    expect(received.map(({ trigger }) => trigger.eventKey)).toEqual(['onfollow', 'onraid']);
    expect(received[1]!.elements[0]!.config.url).toContain('/alert/?');
  });

  it('changes the language of the messages, but not the one the person wrote', async () => {
    mockSession();
    const received = mockOverlay();
    renderApp(PAGE);
    const dialog = await openDialog();
    await writeTemplate('Message: Follow', 'Yay, {DATA.user_name}!');
    await chooseOption('Language of the messages', 'Español');
    await userEvent.click(saveButton(dialog, 'Add 6 alerts'));
    await findToast('6 alerts saved.');
    expect(received[0]!.elements[0]!.config.url).toContain('text=Yay, {DATA.user_name}!&');
    expect(received[1]!.elements[0]!.config.url).toContain('¡Gracias por suscribirte');
  });

  it('needs an event, and a message in each one', async () => {
    mockSession();
    mockOverlay();
    renderApp(PAGE);
    const dialog = await openDialog();
    await writeTemplate('Message: Follow', ' ');
    expect(saveButton(dialog, 'Add 6 alerts').disabled).toBe(true);
    await userEvent.click(checkbox(dialog, 'Follow'));
    expect(saveButton(dialog, 'Add 5 alerts').disabled).toBe(false);
    for (const name of NAMES.slice(1)) await userEvent.click(checkbox(dialog, name));
    expect(saveButton(dialog, 'Add 0 alerts').disabled).toBe(true);
  });

  it('says why one could not be saved and stays open, keeping the ones before it', async () => {
    mockSession();
    const received = mockOverlay({ fails: 'onsub' });
    renderApp(PAGE);
    await userEvent.click(saveButton(await openDialog(), 'Add 6 alerts'));
    expect(await screen.findByText(/It did not work\./)).toBeTruthy();
    expect(received.map(({ trigger }) => trigger.eventKey)).toEqual(['onfollow']);
    expect(screen.getByRole('dialog', { name: 'Base alerts' })).toBeTruthy();
  });

  it('shows the new alert in the editor when its event was open, where waiting its turn can be turned off', async () => {
    mockSession();
    const received = mockOverlay({ configured: ['onfollow'] });
    renderApp(PAGE);
    await userEvent.click(await screen.findByRole('button', { name: 'Follow' }));
    const dialog = await openDialog();
    for (const name of NAMES) await userEvent.click(checkbox(dialog, name));
    await userEvent.click(saveButton(dialog, 'Replace 1 alert'));
    await findToast('1 alert saved.');

    const queued = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Wait its turn' });
    expect(queued.checked).toBe(true);
    await userEvent.click(queued);
    await userEvent.click(screen.getByRole('button', { name: 'Save elements' }));
    await waitFor(() => expect(received).toHaveLength(2));
    expect(received[1]).toEqual({ ...received[0], queued: false });
  });

  it('keeps the notice closed once dismissed, with the button still there', async () => {
    mockSession();
    mockOverlay();
    const { unmount } = renderApp(PAGE);
    await skipGuide();
    await userEvent.click(await screen.findByRole('button', { name: 'Close this notice' }));
    expect(screen.queryByText('Start with the base alerts')).toBeNull();
    unmount();
    renderApp(PAGE);
    await openDialog();
    expect(screen.queryByText('Start with the base alerts')).toBeNull();
  });
});
