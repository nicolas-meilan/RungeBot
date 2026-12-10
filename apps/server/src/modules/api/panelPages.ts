import { existsSync } from 'fs';
import path from 'path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { getPanelDir } from '@runge-bot/config/paths';
import logger from '@runge-bot/core/utils/logger';

/** Paths the server answers itself: the panel never takes them, not even as its fallback. */
const SERVER_PATHS = ['/api', '/auth', '/overlay', '/overlay-app', '/overlay-assets', '/events', '/health'];

export const isServerPath = (pathname: string): boolean => SERVER_PATHS.some((prefix) => (
  pathname === prefix || pathname.startsWith(`${prefix}/`)
));

/** Vite puts a hash in every asset name, so they never change; index.html always revalidates. */
const setCacheHeaders = (res: Response, filePath: string): void => {
  const immutable = filePath.includes(`${path.sep}assets${path.sep}`);
  res.setHeader('Cache-Control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
};

/**
 * Serves the panel's build (`yarn build:web`) at /: its files, and index.html for any other GET that
 * is not a server path, so the front's routes load on a reload. Without the build the server starts
 * anyway and says how to build it.
 */
@Injectable()
export class PanelPages implements OnModuleInit {
  constructor(@Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost) {}

  /** Runs after Nest registers its routes and before its 404 handler, so it only gets what no route took. */
  onModuleInit(): void {
    const dir = getPanelDir();
    const indexPath = path.join(dir, 'index.html');
    if (!existsSync(indexPath)) {
      logger.warn('The panel is not built: run `yarn build:web` to serve it.');
      return;
    }
    const files = express.static(dir, { index: false, setHeaders: setCacheHeaders });
    this.adapterHost.httpAdapter.use((req: Request, res: Response, next: NextFunction) => {
      if ((req.method !== 'GET' && req.method !== 'HEAD') || isServerPath(req.path)) return next();
      files(req, res, () => {
        // A missing file (it has an extension) is a 404, not the panel.
        if (path.extname(req.path)) return next();
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(indexPath, (error) => error && next(error));
      });
    });
  }
}
