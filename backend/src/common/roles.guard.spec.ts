import { ForbiddenException } from '@nestjs/common';
import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RolesGuard } from './roles.guard';

describe('RolesGuard', () => {
  const handler = {};
  const controller = {};

  function context(role?: string): ExecutionContext {
    return {
      getHandler: () => handler,
      getClass: () => controller,
      switchToHttp: () => ({
        getRequest: () => (role ? { user: { id: 'user-id', role } } : {}),
      }),
    } as unknown as ExecutionContext;
  }

  function createGuard(roles: string[] | undefined): RolesGuard {
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue(roles),
    } as unknown as Reflector;
    return new RolesGuard(reflector);
  }

  it('allows a user with an allowed role', () => {
    expect(createGuard(['ADMIN', 'MANAGER']).canActivate(context('MANAGER'))).toBe(
      true,
    );
  });

  it('denies a user whose role is not allowed', () => {
    expect(() => createGuard(['ADMIN']).canActivate(context('EMPLOYEE'))).toThrow(
      ForbiddenException,
    );
  });

  it('does not restrict handlers without role metadata', () => {
    expect(createGuard(undefined).canActivate(context())).toBe(true);
  });
});
