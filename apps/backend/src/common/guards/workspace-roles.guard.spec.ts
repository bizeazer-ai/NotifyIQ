import { Reflector } from '@nestjs/core';
import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { WorkspaceRolesGuard } from './workspace-roles.guard.js';

describe('WorkspaceRolesGuard', () => {
  let guard: WorkspaceRolesGuard;
  let reflector: Reflector;

  const createMockContext = (user?: { role?: string; userId?: string }): ExecutionContext => {
    const request = { user };
    return {
      getHandler: jest.fn(),
      getClass: jest.fn(),
      switchToHttp: jest.fn().mockReturnValue({
        getRequest: () => request,
      }),
    } as unknown as ExecutionContext;
  };

  beforeEach(() => {
    reflector = new Reflector();
    guard = new WorkspaceRolesGuard(reflector);
  });

  it('should permit access if no roles are defined on handler or class', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);
    const context = createMockContext({ role: 'viewer' });

    expect(guard.canActivate(context)).toBe(true);
  });

  it('should throw UnauthorizedException if request has no authenticated user', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['admin']);
    const context = createMockContext(undefined);

    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('should grant universal access to owner role regardless of required roles', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['admin']);
    const context = createMockContext({ role: 'owner' });

    expect(guard.canActivate(context)).toBe(true);
  });

  it('should allow exact role match', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['agent']);
    const context = createMockContext({ role: 'agent' });

    expect(guard.canActivate(context)).toBe(true);
  });

  it('should permit admin to access agent or viewer endpoints by hierarchy', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['agent']);
    const contextAgent = createMockContext({ role: 'admin' });
    expect(guard.canActivate(contextAgent)).toBe(true);

    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['viewer']);
    const contextViewer = createMockContext({ role: 'admin' });
    expect(guard.canActivate(contextViewer)).toBe(true);
  });

  it('should permit agent to access viewer endpoints by hierarchy', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['viewer']);
    const context = createMockContext({ role: 'agent' });

    expect(guard.canActivate(context)).toBe(true);
  });

  it('should throw ForbiddenException if agent tries to access admin endpoint', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['admin']);
    const context = createMockContext({ role: 'agent' });

    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });

  it('should throw ForbiddenException if viewer tries to access agent endpoint', () => {
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['agent']);
    const context = createMockContext({ role: 'viewer' });

    expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
  });
});
