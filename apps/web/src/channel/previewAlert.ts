import type { DocsLanguage as Language } from '../docs/model';
import { baseAlertMessage, baseAlertUrl, type BaseAlertEvent } from '../content/overlay/baseAlerts';
import { fillPreviewSample } from './previewSamples';

/** The base alert of the event, as the overlay shows it, with the preview's sample data, silent, a little shorter, and lighter to draw. */
export const previewAlertUrl = (language: Language, event: BaseAlertEvent): string => {
  const url = new URL(baseAlertUrl(event, fillPreviewSample(baseAlertMessage(language, event)), false));
  url.searchParams.set('vol', '0');
  url.searchParams.set('dur', '5');
  url.searchParams.set('lite', '1');
  url.searchParams.delete('gifted');
  return url.toString();
};
