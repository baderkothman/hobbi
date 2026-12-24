import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { ERROR_CODES, type ErrorCode, type ProblemDetails } from '@hobbi/validation';
import type { Request, Response } from 'express';
import { getRequestId } from './request-context.js';
import { ProblemException } from './problem.exception.js';

const KNOWN_CODES = new Set<string>(ERROR_CODES);
const isErrorCode = (code: string): code is ErrorCode => KNOWN_CODES.has(code);

const STATUS_CODES: Partial<Record<number, { code: ErrorCode; title: string }>> = {
  400: { code: 'BAD_REQUEST', title: 'Bad Request' },
  401: { code: 'UNAUTHENTICATED', title: 'Authentication required' },
  403: { code: 'FORBIDDEN', title: 'Forbidden' },
  404: { code: 'NOT_FOUND', title: 'Not Found' },
  405: { code: 'METHOD_NOT_ALLOWED', title: 'Method Not Allowed' },
  409: { code: 'CONFLICT', title: 'Conflict' },
  413: { code: 'PAYLOAD_TOO_LARGE', title: 'Payload Too Large' },
  415: { code: 'UNSUPPORTED_MEDIA_TYPE', title: 'Unsupported Media Type' },
  422: { code: 'BUSINESS_RULE_VIOLATION', title: 'Unprocessable Content' },
  429: { code: 'RATE_LIMITED', title: 'Too Many Requests' },
  503: { code: 'SERVICE_UNAVAILABLE', title: 'Service Unavailable' },
};

/** Errors raised before Nest's pipeline (body-parser) carry `type` and `status`. */
interface ParserError {
  type?: string;
  status?: number;
}

export function problemTypeUri(code: ErrorCode): string {
  // RFC 9457 allows a relative URI reference; it does not need to resolve.
  return `/problems/${code.toLowerCase().replace(/_/g, '-')}`;
}

/**
 * Renders every error as `application/problem+json` (API_STANDARDS §4). Unexpected errors are
 * logged with their stack and returned as a generic 500 with no internal detail.
 */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') throw exception;
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();
    const problem = this.toProblem(exception);
    problem.requestId = getRequestId(req);

    if (problem.status >= 500) {
      this.logger.error(
        { msg: 'unhandled error', requestId: getRequestId(req), method: req.method, path: req.path },
        exception instanceof Error ? exception.stack : String(exception),
      );
    }
    if (res.headersSent) return;
    res.status(problem.status).type('application/problem+json').json(problem);
  }

  private toProblem(exception: unknown): ProblemDetails {
    if (exception instanceof ProblemException) {
      const { status, code, title, detail, errors } = exception.problem;
      return this.build(status, code, title, detail, errors);
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const known = STATUS_CODES[status];
      const message = this.messageOf(exception);
      if (status === 403 && /cross-origin/i.test(message ?? '')) {
        return this.build(403, 'CSRF_REJECTED', 'Cross-origin request rejected');
      }
      // Errors tagged with one of our stable codes: a problem rebuilt by `@nestjs/idempotency` on
      // replay, or the package's own rejections (`{ code: 'IDEMPOTENCY_KEY_REUSED', … }`).
      const body = exception.getResponse() as { code?: unknown; title?: unknown; detail?: unknown; errors?: unknown };
      const tagged = exception.errorCode ?? (typeof body === 'object' && body !== null && typeof body.code === 'string' ? body.code : undefined);
      if (tagged && status < 500 && isErrorCode(tagged)) {
        const title = typeof body?.title === 'string' ? body.title : (known?.title ?? 'Request rejected');
        const detail = typeof body?.detail === 'string' ? body.detail : message;
        const errors = Array.isArray(body?.errors) ? (body.errors as ProblemDetails['errors']) : undefined;
        return this.build(status, tagged, title, detail, errors);
      }
      if (known) {
        // Client-facing 4xx messages from Nest and its packages are safe to surface as `detail`.
        return this.build(status, known.code, known.title, status < 500 ? message : undefined);
      }
      return this.internal();
    }
    const parser = exception as ParserError;
    if (parser?.type === 'entity.too.large') return this.build(413, 'PAYLOAD_TOO_LARGE', 'Payload Too Large');
    if (parser?.type === 'entity.parse.failed') {
      return this.build(400, 'BAD_REQUEST', 'Bad Request', 'The request body is not valid JSON.');
    }
    if (parser?.type === 'encoding.unsupported' || parser?.type === 'charset.unsupported') {
      return this.build(415, 'UNSUPPORTED_MEDIA_TYPE', 'Unsupported Media Type');
    }
    return this.internal();
  }

  private messageOf(exception: HttpException): string | undefined {
    const response = exception.getResponse();
    if (typeof response === 'string') return response;
    const message = (response as { message?: unknown }).message;
    if (typeof message === 'string') return message;
    if (Array.isArray(message)) return message.filter((m) => typeof m === 'string').join('; ');
    return undefined;
  }

  private internal(): ProblemDetails {
    return this.build(HttpStatus.INTERNAL_SERVER_ERROR, 'INTERNAL_ERROR', 'Internal Server Error');
  }

  private build(
    status: number,
    code: ErrorCode,
    title: string,
    detail?: string,
    errors?: ProblemDetails['errors'],
  ): ProblemDetails {
    return {
      type: problemTypeUri(code),
      title,
      status,
      code,
      ...(detail ? { detail } : {}),
      ...(errors?.length ? { errors } : {}),
    };
  }
}
