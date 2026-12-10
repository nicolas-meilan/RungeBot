import { existsSync } from 'fs';
import path from 'path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { getOverlayAppDir } from '@runge-bot/config/paths';
import logger from '@runge-bot/core/utils/logger';

/** Serves the built OBS client and its hashed assets under /overlay-app/. */
@Injectable()
export class OverlayAppPages implements OnModuleInit {
  constructor(@Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost) {}

  onModuleInit(): void {
    const dir = getOverlayAppDir();
    const indexPath = path.join(dir, 'index.html');
    if (!existsSync(indexPath)) {
      logger.warn('The OBS overlay runtime is not built: run `yarn build:overlay`.');
      return;
    }
    const files = express.static(dir, { index: false, setHeaders: (response, file) => {
      response.setHeader('Cache-Control', file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache');
    } });
    this.adapterHost.httpAdapter.use('/overlay-app', (req: Request, res: Response, next: NextFunction) => {
      files(req, res, () => {
        if (path.extname(req.path)) return next();
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(indexPath, (error) => error && next(error));
      });
    });
  }
}
