import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { getRequestId } from './request-context.js';

const logger = new Logger('HTTP');

/**
 * One structured line per request. Logs the route path only — never the query string (search
 * terms, tokens), headers or bodies (API_STANDARDS §14).
 */
export function accessLogMiddleware(req: Request, res: Response, next: NextFunction): void {
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
    if (req.path.startsWith('/health/')) return; // probes would drown the log
    const line = {
      msg: 'request',
      method: req.method,
      path: req.path,
      status: res.statusCode,
      durationMs: Math.round(durationMs * 10) / 10,
      requestId: getRequestId(req),
    };
    if (res.statusCode >= 500) logger.error(line);
    else if (res.statusCode >= 400) logger.warn(line);
    else logger.log(line);
  });
  next();
}
