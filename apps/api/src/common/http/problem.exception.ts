import { HttpException } from '@nestjs/common';
import type { ErrorCode, ProblemDetails } from '@hobbi/validation';

export interface ProblemInit {
  status: number;
  code: ErrorCode;
  title: string;
  detail?: string;
  errors?: ProblemDetails['errors'];
}

/**
 * Throw this from services for every expected failure. The global filter renders it as
 * RFC 9457 problem details with the stable `code` (API_STANDARDS §4).
 */
export class ProblemException extends HttpException {
  constructor(readonly problem: ProblemInit) {
    // The response body is the problem itself, tagged with its code, so a copy rebuilt from it
    // (an `Idempotency-Key` replay rebuilds a plain HttpException) still renders identically.
    super({ ...problem }, problem.status, { errorCode: problem.code });
  }

  static notFound(detail?: string): ProblemException {
    return new ProblemException({ status: 404, code: 'NOT_FOUND', title: 'Not Found', detail });
  }

  static forbidden(detail?: string): ProblemException {
    return new ProblemException({ status: 403, code: 'FORBIDDEN', title: 'Forbidden', detail });
  }

  static conflict(code: ErrorCode, title: string, detail?: string): ProblemException {
    return new ProblemException({ status: 409, code, title, detail });
  }

  static businessRule(code: ErrorCode, title: string, detail?: string): ProblemException {
    return new ProblemException({ status: 422, code, title, detail });
  }
}
