import http, { IncomingMessage, ServerResponse } from 'http';
import fs from 'fs';
import logger from '../utils/logger';
import { getAppConfig } from '../config/appConfig';
import { getAssetPath } from '../config/paths';
import type { ChannelRepository } from '../domain/ports';

const OVERLAY_PATH = /^\/overlay\/([^/?#]+)$/;

/** URL of a channel's overlay page, to add as a browser source in OBS. */
export const getOverlayPageUrl = (overlayToken: string): string => {
  const port = getAppConfig().overlay.viewsPort;
  return `http://localhost:${port ?? '<OBS_VIEWS_PORT>'}/overlay/${overlayToken}`;
};

/** URL of the events WebSocket for one overlay token, under BOT_EVENTS_URL. */
const getOverlayEventsUrl = (overlayToken: string): string => (
  `${getAppConfig().overlay.botEventsUrl.replace(/\/+$/, '')}/events/${overlayToken}`
);

const notFound = (res: ServerResponse) => {
  res.statusCode = 404;
  res.end('Page not found');
};

/**
 * Serves each channel's overlay page at /overlay/<overlay_token>. Returns the server so it can be
 * closed, or undefined when it could not start.
 */
const startObsViewsServer = (
  channels: Pick<ChannelRepository, 'getChannelIdByOverlayToken'>,
): http.Server | undefined => {
  try {
    const hostname = '0.0.0.0';
    const overlay = getAppConfig().overlay;
    const port = overlay.viewsPort ?? 0;

    const serveOverlay = (token: string, res: ServerResponse) => {
      fs.readFile(getAssetPath('obsViews', 'botEventsHandler.html'), 'utf8', (err, data) => {
        if (err) {
          res.statusCode = 500;
          res.end('Error reading the HTML file');
          return;
        }
        const finalData = data
          .replace('__WEBSOCKET_URL__', getOverlayEventsUrl(token))
          .replace('__OBS_VIEWS_WS_URL__', overlay.viewsWsUrl)
          .replace('__OBS_CLIPS_FONT_NAME__', overlay.clipsFontName)
          .replace('__OBS_OFFLINE_SCENE_NAME__', overlay.offlineSceneName)
          .replace('__OBS_COUNTDOWN_URL__', overlay.countdownUrl)
          .replace('__VALORANT_RANDOM_PICKER_URL__', overlay.valorantRandomPickerUrl)
          .replace('__PASSWORD__', overlay.botEventsPassword)
          .replace('__AITUM_DENY_LIST__', overlay.aitumOutputDenyList);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html');
        res.end(finalData);
      });
    };

    const requestHandler = (req: IncomingMessage, res: ServerResponse) => {
      const token = OVERLAY_PATH.exec(req.url ?? '')?.[1];
      if (!token) {
        notFound(res);
        return;
      }
      channels.getChannelIdByOverlayToken(token).then((channelId) => {
        if (channelId === undefined) notFound(res);
        else serveOverlay(token, res);
      }).catch((error: unknown) => {
        logger.error('Could not look up the overlay token:', error instanceof Error ? error.message : error);
        res.statusCode = 500;
        res.end('Error loading the overlay');
      });
    };

    const server = http.createServer(requestHandler);

    server.listen(port, hostname, () => {
      logger.info(`Obs views server running`);
    });
    return server;
  } catch {
    logger.error('Error starting obs views server');
    return undefined;
  }
};

export default startObsViewsServer;
