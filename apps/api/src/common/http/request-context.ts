import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export const REQUEST_ID_HEADER = 'x-request-id';
const INBOUND_ID = /^[A-Za-z0-9._-]{8,128}$/;

const REQUEST_ID = Symbol('hobbi:request-id');
type WithRequestId = Request & { [REQUEST_ID]?: string };

export function getRequestId(req: Request): string | undefined {
  return (req as WithRequestId)[REQUEST_ID];
}

/** Accepts a well-formed inbound `X-Request-Id` (e.g. from the edge proxy) or generates one, and echoes it. */
export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const inbound = req.header(REQUEST_ID_HEADER);
  const id = inbound && INBOUND_ID.test(inbound) ? inbound : randomUUID();
  (req as WithRequestId)[REQUEST_ID] = id;
  res.setHeader('X-Request-Id', id);
  next();
}
