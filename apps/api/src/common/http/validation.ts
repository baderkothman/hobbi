import {
  StandardSchemaValidationPipe,
  type ArgumentMetadata,
  type StandardSchemaValidationPipeOptions,
} from '@nestjs/common';
import { ProblemException } from './problem.exception.js';

type Issues = Parameters<NonNullable<StandardSchemaValidationPipeOptions['exceptionFactory']>>[0];
type Issue = Issues[number];

const MAX_REPORTED_ISSUES = 50;

/** Carries the raw issues from the base pipe to `transform()`, which knows where the value came from. */
class IssuesError extends Error {
  constructor(readonly issues: Issues) {
    super('Validation failed');
  }
}

function issuePath(issue: Issue): string {
  return (issue.path ?? [])
    .map((segment) => (typeof segment === 'object' && segment !== null ? segment.key : segment))
    .map(String)
    .join('.');
}

/**
 * `StandardSchemaValidationPipe` whose failures become `400 VALIDATION_FAILED` problem details with
 * a path per issue, prefixed by where the value came from (`body.title`, `query.limit`).
 */
export class ProblemValidationPipe extends StandardSchemaValidationPipe {
  constructor() {
    super({ transform: true, exceptionFactory: (issues) => new IssuesError(issues) });
  }

  override async transform<T = any>(value: T, metadata: ArgumentMetadata): Promise<T> {
    try {
      return await super.transform(value, metadata);
    } catch (error) {
      if (!(error instanceof IssuesError)) throw error;
      const where = metadata.type === 'custom' ? 'value' : metadata.type;
      const prefix = metadata.data ? `${where}.${metadata.data}` : where;
      throw new ProblemException({
        status: 400,
        code: 'VALIDATION_FAILED',
        title: 'Validation failed',
        detail: 'One or more values are invalid.',
        errors: error.issues.slice(0, MAX_REPORTED_ISSUES).map((issue) => {
          const path = issuePath(issue);
          return { path: path ? `${prefix}.${path}` : prefix, message: issue.message };
        }),
      });
    }
  }
}
