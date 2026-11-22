import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { UserStatus } from '@prisma/client';
import { Request } from 'express';
import { AuthUser } from './auth-user';
import { PrismaService } from '../prisma/prisma.service';

interface AccessPayload {
  sub: string;
  email: string;
  role: string;
}

type AuthenticatedRequest = Request & { user?: AuthUser };

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authorization = request.headers.authorization;
    const [scheme, token] = authorization?.split(' ') ?? [];
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Authentication is required.');
    }

    let payload: AccessPayload;
    try {
      payload = await this.jwtService.verifyAsync<AccessPayload>(token);
    } catch {
      throw new UnauthorizedException('Invalid or expired access token.');
    }
    if (!payload.sub || !payload.email || !payload.role) {
      throw new UnauthorizedException('Invalid access token.');
    }

    const currentUser = await this.prisma.user.findFirst({
      where: { id: payload.sub, status: UserStatus.ACTIVE, deletedAt: null },
      select: { id: true, email: true, role: { select: { code: true } } },
    });
    if (
      !currentUser ||
      currentUser.email !== payload.email ||
      currentUser.role.code !== payload.role
    ) {
      throw new UnauthorizedException('Account or permissions have changed.');
    }
    request.user = {
      id: currentUser.id,
      email: currentUser.email,
      role: currentUser.role.code,
    };
    return true;
  }
}
