import { getAppConfig } from './appConfig';

/** URL of a channel's overlay page, to add as a browser source in OBS. */
export const getOverlayPageUrl = (overlayToken: string): string => {
  const port = getAppConfig().overlay.viewsPort;
  return `http://localhost:${port ?? '<OBS_VIEWS_PORT>'}/overlay/${overlayToken}`;
};
