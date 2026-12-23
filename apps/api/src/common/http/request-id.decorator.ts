import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { getRequestId } from './request-context.js';

/** The request's correlation id, for audit records. */
export const RequestId = createParamDecorator((_data: unknown, context: ExecutionContext) =>
  getRequestId(context.switchToHttp().getRequest<Request>()),
);
