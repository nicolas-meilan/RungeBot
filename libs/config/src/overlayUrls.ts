import { getAppConfig } from './appConfig';

/** URL of a channel's overlay page, to add as a browser source in OBS. */
export const getOverlayPageUrl = (overlayToken: string): string => (
  `http://localhost:${getAppConfig().server.port}/overlay/${overlayToken}`
);
