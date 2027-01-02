import { getAppConfig } from './appConfig';
import { getPublicOrigin } from './publicServer';

/** URL of a channel's overlay page, to add as a browser source in OBS. */
export const getOverlayPageUrl = (overlayToken: string): string => (
  `${getPublicOrigin() ?? `http://localhost:${getAppConfig().server.port}`}/overlay/${overlayToken}`
);
