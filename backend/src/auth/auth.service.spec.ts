import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { hash } from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { AuthService } from './auth.service';
import { MailService } from './mail.service';

describe('AuthService', () => {
  const activeUser = {
    id: 'user-id',
    email: 'agent@example.test',
    firstName: 'Casey',
    lastName: 'Agent',
    status: 'ACTIVE',
    deletedAt: null,
    role: { code: 'EMPLOYEE', name: 'Employee' },
    passwordHash: '',
    failedLoginAttempts: 0,
    lockedUntil: null,
  };

  function createService() {
    const findUnique = jest.fn().mockResolvedValue(activeUser);
    const update = jest.fn().mockResolvedValue({ failedLoginAttempts: 1 });
    const createRefreshToken = jest.fn().mockResolvedValue({});
    const signAsync = jest.fn().mockResolvedValue('signed-access-token');
    const prisma = {
      user: { findUnique, update },
      refreshToken: { create: createRefreshToken },
    } as unknown as PrismaService;
    const jwt = { signAsync } as unknown as JwtService;
    const config = {
      getOrThrow: jest.fn().mockReturnValue('refresh-secret-with-sufficient-length'),
    } as unknown as ConfigService;
    const mail = {
      sendPasswordReset: jest.fn(),
      assertConfigured: jest.fn(),
    } as unknown as MailService;

    return {
      service: new AuthService(prisma, jwt, config, mail),
      findUnique,
      update,
      createRefreshToken,
      signAsync,
    };
  }

  beforeAll(async () => {
    activeUser.passwordHash = await hash('correct-password', 4);
  });

  it('issues tokens without exposing password or lockout fields', async () => {
    const { service, findUnique, update, createRefreshToken, signAsync } =
      createService();

    const result = await service.login({
      email: 'AGENT@example.test',
      password: 'correct-password',
    });

    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { email: 'agent@example.test' } }),
    );
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: activeUser.id },
        data: expect.objectContaining({
          failedLoginAttempts: 0,
          lockedUntil: null,
        }),
      }),
    );
    expect(signAsync).toHaveBeenCalledWith({
      sub: activeUser.id,
      email: activeUser.email,
      role: activeUser.role.code,
    });
    expect(createRefreshToken).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: activeUser.id,
        tokenHash: expect.any(String),
        expiresAt: expect.any(Date),
      }),
    });
    const storedRefreshToken = createRefreshToken.mock.calls[0][0].data.tokenHash;
    expect(storedRefreshToken).toMatch(/^[a-f0-9]{64}$/);
    expect(storedRefreshToken).not.toBe(result.refreshToken);
    expect(result).toMatchObject({
      accessToken: 'signed-access-token',
      user: {
        id: activeUser.id,
        email: activeUser.email,
        role: activeUser.role,
      },
    });
    expect(result.user).not.toHaveProperty('passwordHash');
    expect(result.user).not.toHaveProperty('failedLoginAttempts');
    expect(result.user).not.toHaveProperty('deletedAt');
  });

  it('increments failed attempts and rejects an incorrect password', async () => {
    const { service, update, createRefreshToken } = createService();

    await expect(
      service.login({ email: activeUser.email, password: 'incorrect' }),
    ).rejects.toThrow(UnauthorizedException);
    expect(update).toHaveBeenCalledWith({
      where: { id: activeUser.id },
      data: { failedLoginAttempts: { increment: 1 } },
      select: { failedLoginAttempts: true },
    });
    expect(createRefreshToken).not.toHaveBeenCalled();
  });

  it('rejects a locked account before comparing the password', async () => {
    const { service, findUnique, update } = createService();
    findUnique.mockResolvedValue({
      ...activeUser,
      lockedUntil: new Date(Date.now() + 60_000),
    });

    await expect(
      service.login({ email: activeUser.email, password: 'correct-password' }),
    ).rejects.toThrow('Account is temporarily locked.');
    expect(update).not.toHaveBeenCalled();
  });
});
