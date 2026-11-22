import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthUser } from '../common/auth-user';
import { PaginationDto } from '../common/pagination.dto';
import { PrismaService } from '../prisma/prisma.service';
import { CreateTeamDto } from './dto/create-team.dto';
import { UpdateTeamDto } from './dto/update-team.dto';

const teamSelect = {
  id: true,
  name: true,
  description: true,
  createdAt: true,
  updatedAt: true,
  members: {
    where: { user: { deletedAt: null, role: { code: { not: 'ADMIN' } } } },
    orderBy: [{ isManager: 'desc' }, { user: { lastName: 'asc' } }],
    select: {
      isManager: true,
      user: {
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          status: true,
          role: { select: { code: true, name: true } },
        },
      },
    },
  },
} satisfies Prisma.TeamSelect;

@Injectable()
export class TeamsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(actor: AuthUser, query: PaginationDto) {
    const where: Prisma.TeamWhereInput = {
      deletedAt: null,
      ...(actor.role === 'MANAGER' ? { members: { some: { userId: actor.id } } } : {}),
      ...(query.search
        ? { name: { contains: query.search, mode: 'insensitive' } }
        : {}),
    };
    const orderBy: Prisma.TeamOrderByWithRelationInput =
      query.sort === 'createdAt'
        ? { createdAt: query.order ?? 'desc' }
        : { name: query.order ?? 'asc' };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.team.findMany({
        where,
        select: teamSelect,
        orderBy,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.team.count({ where }),
    ]);
    return { data, page: query.page, limit: query.limit, total };
  }

  async getById(actor: AuthUser, teamId: string) {
    const team = await this.prisma.team.findFirst({
      where: {
        id: teamId,
        deletedAt: null,
        ...(actor.role === 'MANAGER'
          ? { members: { some: { userId: actor.id } } }
          : {}),
      },
      select: teamSelect,
    });
    if (!team) throw new NotFoundException('Team was not found.');
    return team;
  }

  async create(dto: CreateTeamDto) {
    const memberUserIds = [...new Set(dto.memberUserIds ?? [])];
    await this.assertMembersExist(memberUserIds);
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const team = await transaction.team.create({
          data: { name: dto.name, description: dto.description },
        });
        if (memberUserIds.length > 0) {
          await transaction.teamMember.createMany({
            data: await this.getMembershipRows(transaction, team.id, memberUserIds),
          });
        }
        return transaction.team.findUniqueOrThrow({
          where: { id: team.id },
          select: teamSelect,
        });
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('A team with this name already exists.');
      }
      throw error;
    }
  }

  async update(teamId: string, dto: UpdateTeamDto) {
    const team = await this.prisma.team.findFirst({
      where: { id: teamId, deletedAt: null },
      select: { id: true },
    });
    if (!team) throw new NotFoundException('Team was not found.');
    const memberUserIds = dto.memberUserIds
      ? [...new Set(dto.memberUserIds)]
      : undefined;
    if (memberUserIds) await this.assertMembersExist(memberUserIds);

    try {
      return await this.prisma.$transaction(async (transaction) => {
        if (memberUserIds) {
          await transaction.teamMember.deleteMany({ where: { teamId } });
          if (memberUserIds.length > 0) {
            await transaction.teamMember.createMany({
              data: await this.getMembershipRows(transaction, teamId, memberUserIds),
            });
          }
        }
        await transaction.team.update({
          where: { id: teamId },
          data: {
            ...(dto.name === undefined ? {} : { name: dto.name }),
            ...(dto.description === undefined ? {} : { description: dto.description }),
          },
        });
        return transaction.team.findUniqueOrThrow({
          where: { id: teamId },
          select: teamSelect,
        });
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('A team with this name already exists.');
      }
      throw error;
    }
  }

  async deactivate(teamId: string): Promise<{ id: string }> {
    const updated = await this.prisma.team.updateMany({
      where: { id: teamId, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    if (updated.count !== 1) throw new NotFoundException('Team was not found.');
    return { id: teamId };
  }

  private async assertMembersExist(userIds: string[]): Promise<void> {
    if (userIds.length === 0) return;
    const count = await this.prisma.user.count({
      where: {
        id: { in: userIds },
        status: 'ACTIVE',
        deletedAt: null,
      },
    });
    if (count !== userIds.length) {
      throw new BadRequestException('One or more selected users are unavailable.');
    }
  }

  private async getMembershipRows(
    transaction: Prisma.TransactionClient,
    teamId: string,
    userIds: string[],
  ) {
    const users = await transaction.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, role: { select: { code: true } } },
    });
    return users.map((user) => ({
      teamId,
      userId: user.id,
      isManager: user.role.code === 'MANAGER',
    }));
  }
}
