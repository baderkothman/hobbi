import {
  Injectable,
  InternalServerErrorException,
  Logger,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { map, type Observable } from 'rxjs';
import type { z } from 'zod';
import { RESPONSE_SCHEMA } from '../swagger/api-endpoint.decorator.js';

/**
 * Parses every handler result through the success schema declared with `@ApiEndpoint`.
 * This keeps responses equal to the documented contract and strips any column that is not part
 * of it, so a repository returning a full row can never leak a field (D-001).
 */
@Injectable()
export class ResponseSchemaInterceptor implements NestInterceptor {
  private readonly logger = new Logger(ResponseSchemaInterceptor.name);

  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const schema = this.reflector.get<z.ZodType | null | undefined>(RESPONSE_SCHEMA, context.getHandler());
    if (!schema) return next.handle();
    return next.handle().pipe(
      map((value: unknown) => {
        const result = schema.safeParse(value);
        if (result.success) return result.data;
        this.logger.error({
          msg: 'response does not match its declared schema',
          handler: `${context.getClass().name}.${context.getHandler().name}`,
          issues: result.error.issues.map((issue) => ({ path: issue.path.join('.'), code: issue.code })),
        });
        throw new InternalServerErrorException();
      }),
    );
  }
}
