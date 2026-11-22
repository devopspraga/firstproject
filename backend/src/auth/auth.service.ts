import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma, UserStatus } from '@prisma/client';
import { compare, hash } from 'bcryptjs';
import { createHmac, randomBytes } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { ChangePasswordDto } from './dto/change-password.dto';
import { LoginDto } from './dto/login.dto';
import { MailService } from './mail.service';

const userSelection = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  status: true,
  deletedAt: true,
  role: { select: { code: true, name: true } },
} satisfies Prisma.UserSelect;

type UserView = Prisma.UserGetPayload<{ select: typeof userSelection }>;
type PublicUser = Omit<UserView, 'deletedAt'>;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly mailService: MailService,
  ) {}

  async login(
    dto: LoginDto,
  ): Promise<{ accessToken: string; user: PublicUser; refreshToken: string }> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase() },
      select: {
        ...userSelection,
        passwordHash: true,
        failedLoginAttempts: true,
        lockedUntil: true,
      },
    });
    if (!user || user.deletedAt || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Email or password is incorrect.');
    }

    const now = new Date();
    if (user.lockedUntil && user.lockedUntil > now) {
      throw new UnauthorizedException(
        'Account is temporarily locked. Try again later.',
      );
    }
    if (!(await compare(dto.password, user.passwordHash))) {
      const updated = await this.prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: { increment: 1 },
        },
        select: { failedLoginAttempts: true },
      });
      if (updated.failedLoginAttempts >= 5) {
        await this.prisma.user.update({
          where: { id: user.id },
          data: {
            failedLoginAttempts: 0,
            lockedUntil: new Date(now.getTime() + 15 * 60_000),
          },
        });
      }
      throw new UnauthorizedException('Email or password is incorrect.');
    }

    const publicUser = this.toPublicUser(user);
    await this.prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: now },
    });
    return { ...(await this.issueTokens(publicUser)), user: publicUser };
  }

  async getCurrentUser(userId: string): Promise<PublicUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: userSelection,
    });
    if (!user || user.deletedAt || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Account is no longer active.');
    }
    return this.toPublicUser(user);
  }

  async refresh(
    token: string | undefined,
  ): Promise<{ accessToken: string; user: PublicUser; refreshToken: string }> {
    if (!token) throw new UnauthorizedException('Refresh session is missing.');
    const tokenHash = this.hashToken(token);
    const saved = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: { select: userSelection } },
    });
    const now = new Date();
    if (
      !saved ||
      saved.revokedAt ||
      saved.expiresAt <= now ||
      saved.user.deletedAt ||
      saved.user.status !== UserStatus.ACTIVE
    ) {
      throw new UnauthorizedException('Refresh session is invalid or expired.');
    }

    const revoked = await this.prisma.refreshToken.updateMany({
      where: { id: saved.id, revokedAt: null, expiresAt: { gt: now } },
      data: { revokedAt: now },
    });
    if (revoked.count !== 1) {
      throw new UnauthorizedException('Refresh session has already been used.');
    }
    return { ...(await this.issueTokens(saved.user)), user: saved.user };
  }

  async logout(token: string | undefined): Promise<void> {
    if (!token) return;
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: this.hashToken(token), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async changePassword(userId: string, dto: ChangePasswordDto): Promise<void> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { passwordHash: true },
    });
    if (!user || !(await compare(dto.currentPassword, user.passwordHash))) {
      throw new BadRequestException('Current password is incorrect.');
    }
    const passwordHash = await hash(dto.newPassword, 12);
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
      this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      }),
      this.prisma.passwordResetToken.updateMany({
        where: { userId, usedAt: null },
        data: { usedAt: now },
      }),
    ]);
  }

  async forgotPassword(email: string): Promise<{ message: string }> {
    const frontendOrigin =
      this.config.get<string>('FRONTEND_ORIGIN') ?? 'http://localhost:5173';
    const user = await this.prisma.user.findFirst({
      where: { email: email.toLowerCase(), status: UserStatus.ACTIVE, deletedAt: null },
      select: { id: true, email: true },
    });
    if (user) {
      const token = randomBytes(32).toString('base64url');
      const tokenHash = this.hashToken(token);
      const expiresAt = new Date(Date.now() + 60 * 60_000);
      await this.prisma.$transaction([
        this.prisma.passwordResetToken.updateMany({
          where: { userId: user.id, usedAt: null },
          data: { usedAt: new Date() },
        }),
        this.prisma.passwordResetToken.create({
          data: { userId: user.id, tokenHash, expiresAt },
        }),
      ]);
      const resetUrl = new URL('/reset-password', frontendOrigin);
      resetUrl.searchParams.set('token', token);
      try {
        await this.mailService.sendPasswordReset(user.email, resetUrl.toString());
      } catch (error) {
        await this.prisma.passwordResetToken.updateMany({
          where: { tokenHash, usedAt: null },
          data: { usedAt: new Date() },
        });
        throw error;
      }
    } else {
      // Keep response behavior independent of whether the account exists.
      await this.mailService.assertConfigured();
    }
    return {
      message: 'If the account exists, password reset instructions have been sent.',
    };
  }

  async resetPassword(token: string, newPassword: string): Promise<void> {
    const tokenHash = this.hashToken(token);
    const passwordHash = await hash(newPassword, 12);
    const now = new Date();
    await this.prisma.$transaction(async (transaction) => {
      const saved = await transaction.passwordResetToken.findUnique({
        where: { tokenHash },
        select: { id: true, userId: true },
      });
      if (!saved)
        throw new BadRequestException('Password reset token is invalid or expired.');

      const consumed = await transaction.passwordResetToken.updateMany({
        where: { id: saved.id, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (consumed.count !== 1) {
        throw new BadRequestException('Password reset token is invalid or expired.');
      }
      await transaction.user.update({
        where: { id: saved.userId },
        data: { passwordHash, failedLoginAttempts: 0, lockedUntil: null },
      });
      await transaction.refreshToken.updateMany({
        where: { userId: saved.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      await transaction.passwordResetToken.updateMany({
        where: { userId: saved.userId, usedAt: null },
        data: { usedAt: now },
      });
    });
  }

  private async issueTokens(
    user: PublicUser,
  ): Promise<{ accessToken: string; refreshToken: string }> {
    const accessToken = await this.jwtService.signAsync({
      sub: user.id,
      email: user.email,
      role: user.role.code,
    });
    const refreshToken = randomBytes(48).toString('base64url');
    await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: this.hashToken(refreshToken),
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60_000),
      },
    });
    return { accessToken, refreshToken };
  }

  private toPublicUser(user: UserView): PublicUser {
    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      status: user.status,
      role: user.role,
    };
  }

  private hashToken(token: string): string {
    return createHmac('sha256', this.config.getOrThrow<string>('JWT_REFRESH_SECRET'))
      .update(token)
      .digest('hex');
  }
}
