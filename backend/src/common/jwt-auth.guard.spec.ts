import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from './jwt-auth.guard';

describe('JwtAuthGuard', () => {
  function createContext() {
    const request = {
      headers: { authorization: 'Bearer signed-token' },
    };
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
    } as unknown as ExecutionContext;
    return { context, request };
  }

  it('loads current role and active status from the database', async () => {
    const verifyAsync = jest.fn().mockResolvedValue({
      sub: 'user-id',
      email: 'manager@example.test',
      role: 'MANAGER',
    });
    const userFindFirst = jest.fn().mockResolvedValue({
      id: 'user-id',
      email: 'manager@example.test',
      role: { code: 'MANAGER' },
    });
    const guard = new JwtAuthGuard(
      { verifyAsync } as unknown as JwtService,
      { user: { findFirst: userFindFirst } } as unknown as PrismaService,
    );
    const { context, request } = createContext();

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(userFindFirst).toHaveBeenCalledWith({
      where: { id: 'user-id', status: 'ACTIVE', deletedAt: null },
      select: { id: true, email: true, role: { select: { code: true } } },
    });
    expect(request).toHaveProperty('user.role', 'MANAGER');
  });

  it('rejects a token when the current role no longer matches', async () => {
    const guard = new JwtAuthGuard(
      {
        verifyAsync: jest.fn().mockResolvedValue({
          sub: 'user-id',
          email: 'manager@example.test',
          role: 'MANAGER',
        }),
      } as unknown as JwtService,
      {
        user: {
          findFirst: jest.fn().mockResolvedValue({
            id: 'user-id',
            email: 'manager@example.test',
            role: { code: 'EMPLOYEE' },
          }),
        },
      } as unknown as PrismaService,
    );

    await expect(guard.canActivate(createContext().context)).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
