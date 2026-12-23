import {
  HttpStatus,
  Injectable,
  SetMetadata,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Observable } from 'rxjs';
import { ProblemException } from '../../common/http/problem.exception.js';
import type { Principal } from './principal.js';

const ALLOW_PENDING_DELETION = 'hobbi:allow-pending-deletion';

/**
 * Marks a route as usable while the account is pending deletion (BR-ACC-8, RBAC_MATRIX "Roles"):
 * reading the profile, cancelling the deletion, signing out and managing sessions.
 */
export const AllowPendingDeletion = () => SetMetadata(ALLOW_PENDING_DELETION, true);

/**
 * Global, deny-by-default restriction for accounts pending deletion. Every route a new module
 * adds is blocked for them unless it opts in with `@AllowPendingDeletion()`.
 *
 * An interceptor rather than a guard on purpose: interceptors run after *all* guards, so
 * `request.user` is always the resolved principal, whatever order modules register their global
 * guards in; and they run before pipes, so the restriction wins over validation errors.
 */
@Injectable()
export class AccountStatusInterceptor implements NestInterceptor {
  constructor(private readonly reflector: Reflector) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const user = context.switchToHttp().getRequest<{ user?: Principal | null }>().user;
    if (user?.status !== 'pending_deletion') return next.handle();
    if (this.reflector.getAllAndOverride<boolean>(ALLOW_PENDING_DELETION, [context.getHandler(), context.getClass()])) {
      return next.handle();
    }
    throw new ProblemException({
      status: HttpStatus.FORBIDDEN,
      code: 'ACCOUNT_PENDING_DELETION',
      title: 'Account pending deletion',
      detail: 'This account is scheduled for deletion. Cancel the deletion to use it again.',
    });
  }
}
