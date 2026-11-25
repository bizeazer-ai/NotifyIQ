import { Injectable, CanActivate, ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { WORKSPACE_ROLES_KEY } from '../decorators/workspace-roles.decorator.js';
import { AuthenticatedRequest } from './auth.guard.js';

@Injectable()
export class WorkspaceRolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(WORKSPACE_ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    // If no roles are explicitly specified, permit access
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;

    if (!user) {
      throw new UnauthorizedException('Authentication credentials missing');
    }

    const userRole = (user.role || '').toLowerCase();

    // Owner role has universal access across all workspace operations
    if (userRole === 'owner') {
      return true;
    }

    // Direct role match
    if (requiredRoles.map((r) => r.toLowerCase()).includes(userRole)) {
      return true;
    }

    // Role hierarchy: 'admin' can access endpoints designed for 'agent' or 'viewer'
    if (userRole === 'admin' && (requiredRoles.includes('agent') || requiredRoles.includes('viewer'))) {
      return true;
    }

    // Role hierarchy: 'agent' can access endpoints designed for 'viewer'
    if (userRole === 'agent' && requiredRoles.includes('viewer')) {
      return true;
    }

    throw new ForbiddenException(
      `Forbidden resource: role '${user.role}' has insufficient privileges. Required roles: ${requiredRoles.join(', ')}`,
    );
  }
}
