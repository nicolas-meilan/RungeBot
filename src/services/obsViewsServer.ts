import http, { IncomingMessage, ServerResponse } from 'http';
import fs from 'fs';
import path from 'path';
import logger from '../utils/logger';
import { getAppConfig } from '../config/appConfig';

/** Serves the overlay page. Returns the server so it can be closed, or undefined when it could not start. */
const startObsViewsServer = (): http.Server | undefined => {
  try {
    const hostname = '0.0.0.0';
    const overlay = getAppConfig().overlay;
    const port = overlay.viewsPort ?? 0;

    const requestHandler = (req: IncomingMessage, res: ServerResponse) => {
      if (req.url === '/') {
        fs.readFile(path.resolve(__dirname, '../../obsViews/botEventsHandler.html'), 'utf8', (err, data) => {
          if (err) {
            res.statusCode = 500;
            res.end('Error reading the HTML file');
            return;
          }
          const finalData = data
            .replace('__WEBSOCKET_URL__', overlay.botEventsUrl)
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
      } else {
        res.statusCode = 404;
        res.end('Page not found');
      }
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
