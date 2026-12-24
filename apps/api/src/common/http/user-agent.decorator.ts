import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

/**
 * The caller's `User-Agent`, for labelling sessions. A custom decorator rather than
 * `@Headers('user-agent')`, which Swagger documents as a *required* header parameter: browsers do
 * not let code set it, and the typed client would demand it (found by the Phase 4 consumption check).
 */
export const UserAgent = createParamDecorator((_data: unknown, context: ExecutionContext): string | undefined => {
  const header = context.switchToHttp().getRequest<Request>().headers['user-agent'];
  return typeof header === 'string' ? header : undefined;
});
