import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, UserStatus } from '@prisma/client';
import { hash } from 'bcryptjs';
import { AuthUser } from '../common/auth-user';
import { PaginationDto } from '../common/pagination.dto';
import { PrismaService } from '../prisma/prisma.service';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';

const userSelect = {
  id: true,
  email: true,
  firstName: true,
  lastName: true,
  status: true,
  presence: true,
  createdAt: true,
  updatedAt: true,
  role: { select: { id: true, code: true, name: true } },
  teamMemberships: {
    where: { team: { deletedAt: null } },
    select: {
      isManager: true,
      team: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.UserSelect;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(actor: AuthUser, query: PaginationDto) {
    const teamIds = actor.role === 'MANAGER' ? await this.getTeamIds(actor.id) : [];
    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      ...(actor.role === 'MANAGER'
        ? {
            teamMemberships: { some: { teamId: { in: teamIds } } },
            role: { code: 'EMPLOYEE' },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              { firstName: { contains: query.search, mode: 'insensitive' } },
              { lastName: { contains: query.search, mode: 'insensitive' } },
              { email: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const orderBy: Prisma.UserOrderByWithRelationInput =
      query.sort === 'firstName'
        ? { firstName: query.order ?? 'asc' }
        : query.sort === 'email'
          ? { email: query.order ?? 'asc' }
          : query.sort === 'createdAt'
            ? { createdAt: query.order ?? 'desc' }
            : { lastName: query.order ?? 'asc' };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        select: userSelect,
        orderBy,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.user.count({ where }),
    ]);
    return { data, page: query.page, limit: query.limit, total };
  }

  async getById(actor: AuthUser, userId: string) {
    const user = await this.prisma.user.findFirst({
      where: {
        id: userId,
        deletedAt: null,
        ...(actor.role === 'MANAGER'
          ? {
              teamMemberships: {
                some: { teamId: { in: await this.getTeamIds(actor.id) } },
              },
              role: { code: 'EMPLOYEE' },
            }
          : {}),
      },
      select: userSelect,
    });
    if (!user) throw new NotFoundException('User was not found.');
    return user;
  }

  async create(actor: AuthUser, dto: CreateUserDto) {
    const role = await this.prisma.role.findUnique({
      where: { code: dto.roleCode },
      select: { id: true, code: true },
    });
    if (!role) throw new BadRequestException('The requested role does not exist.');
    const teamIds = [...new Set(dto.teamIds ?? [])];
    if (actor.role === 'MANAGER') {
      const managerTeamIds = await this.getTeamIds(actor.id);
      if (
        role.code !== 'EMPLOYEE' ||
        teamIds.length === 0 ||
        teamIds.some((teamId) => !managerTeamIds.includes(teamId))
      ) {
        throw new ForbiddenException(
          'Managers can create employees only within their own teams.',
        );
      }
    }
    await this.assertTeamsExist(teamIds);

    const passwordHash = await hash(dto.password, 12);
    try {
      const user = await this.prisma.user.create({
        data: {
          email: dto.email.toLowerCase(),
          passwordHash,
          firstName: dto.firstName,
          lastName: dto.lastName,
          roleId: role.id,
          teamMemberships: {
            create: teamIds.map((teamId) => ({
              teamId,
              isManager: role.code === 'MANAGER',
            })),
          },
        },
        select: userSelect,
      });
      return user;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('A user with this email already exists.');
      }
      throw error;
    }
  }

  async update(actor: AuthUser, userId: string, dto: UpdateUserDto) {
    const target = await this.getById(actor, userId);
    if (actor.role === 'MANAGER') {
      if (target.role.code !== 'EMPLOYEE' || dto.roleCode || dto.teamIds) {
        throw new ForbiddenException(
          'Managers can update employee details but cannot change roles or team assignments.',
        );
      }
    }
    const data: Prisma.UserUpdateInput = {
      ...(dto.firstName === undefined ? {} : { firstName: dto.firstName }),
      ...(dto.lastName === undefined ? {} : { lastName: dto.lastName }),
      ...(dto.status === undefined ? {} : { status: dto.status as UserStatus }),
    };

    const role = dto.roleCode
      ? await this.prisma.role.findUnique({ where: { code: dto.roleCode } })
      : undefined;
    if (dto.roleCode && !role) {
      throw new BadRequestException('The requested role does not exist.');
    }
    const teamIds = dto.teamIds ? [...new Set(dto.teamIds)] : undefined;
    if (teamIds) await this.assertTeamsExist(teamIds);

    return this.prisma.$transaction(async (transaction) => {
      if (teamIds) {
        await transaction.teamMember.deleteMany({ where: { userId } });
      }
      if (role) {
        await transaction.teamMember.updateMany({
          where: { userId },
          data: { isManager: role.code === 'MANAGER' },
        });
      }
      return transaction.user.update({
        where: { id: userId },
        data: {
          ...data,
          ...(role ? { role: { connect: { id: role.id } } } : {}),
          ...(teamIds
            ? {
                teamMemberships: {
                  create: teamIds.map((teamId) => ({
                    teamId,
                    isManager:
                      role?.code === 'MANAGER' || target.role.code === 'MANAGER',
                  })),
                },
              }
            : {}),
        },
        select: userSelect,
      });
    });
  }

  async deactivate(actor: AuthUser, userId: string): Promise<{ id: string }> {
    const target = await this.getById(actor, userId);
    if (actor.role === 'MANAGER' && target.role.code !== 'EMPLOYEE') {
      throw new ForbiddenException('Managers can deactivate employees only.');
    }
    if (target.id === actor.id) {
      throw new BadRequestException('You cannot deactivate your own account.');
    }
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { status: UserStatus.INACTIVE, deletedAt: now },
      }),
      this.prisma.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      }),
    ]);
    return { id: userId };
  }

  private async getTeamIds(userId: string): Promise<string[]> {
    const memberships = await this.prisma.teamMember.findMany({
      where: { userId, team: { deletedAt: null } },
      select: { teamId: true },
    });
    return memberships.map(({ teamId }) => teamId);
  }

  private async assertTeamsExist(teamIds: string[]): Promise<void> {
    if (teamIds.length === 0) return;
    const count = await this.prisma.team.count({
      where: { id: { in: teamIds }, deletedAt: null },
    });
    if (count !== teamIds.length) {
      throw new BadRequestException('One or more selected teams are unavailable.');
    }
  }
}
