import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { LeadStatus, Prisma, UserStatus } from '@prisma/client';
import { AuthUser } from '../common/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { CustomersService } from '../customers/customers.service';
import { CreateLeadDto } from './dto/create-lead.dto';
import { LeadQueryDto } from './dto/lead-query.dto';
import { UpdateLeadDto } from './dto/update-lead.dto';

const leadSelect = {
  id: true,
  title: true,
  status: true,
  value: true,
  source: true,
  expectedAt: true,
  createdAt: true,
  updatedAt: true,
  owner: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      role: { select: { code: true } },
    },
  },
  customer: {
    select: { id: true, firstName: true, lastName: true, company: true, email: true },
  },
} satisfies Prisma.LeadSelect;

@Injectable()
export class LeadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly customersService: CustomersService,
  ) {}

  async list(actor: AuthUser, query: LeadQueryDto) {
    const filters: Prisma.LeadWhereInput[] = [
      { deletedAt: null },
      await this.getScope(actor),
    ];
    if (query.status) filters.push({ status: query.status });
    if (query.ownerId) filters.push({ ownerId: query.ownerId });
    if (query.search) {
      filters.push({
        OR: [
          { title: { contains: query.search, mode: 'insensitive' } },
          { source: { contains: query.search, mode: 'insensitive' } },
          {
            customer: {
              OR: [
                { firstName: { contains: query.search, mode: 'insensitive' } },
                { lastName: { contains: query.search, mode: 'insensitive' } },
                { company: { contains: query.search, mode: 'insensitive' } },
              ],
            },
          },
        ],
      });
    }
    const where: Prisma.LeadWhereInput = {
      AND: filters,
    };
    const orderBy: Prisma.LeadOrderByWithRelationInput =
      query.sort === 'status'
        ? { status: query.order ?? 'asc' }
        : query.sort === 'value'
          ? { value: query.order ?? 'desc' }
          : query.sort === 'createdAt'
            ? { createdAt: query.order ?? 'desc' }
            : query.sort === 'updatedAt'
              ? { updatedAt: query.order ?? 'desc' }
              : { title: query.order ?? 'asc' };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.lead.findMany({
        where,
        select: leadSelect,
        orderBy,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.lead.count({ where }),
    ]);
    return { data, page: query.page, limit: query.limit, total };
  }

  async getById(actor: AuthUser, leadId: string) {
    const lead = await this.prisma.lead.findFirst({
      where: {
        id: leadId,
        deletedAt: null,
        ...(await this.getScope(actor)),
      },
      select: leadSelect,
    });
    if (!lead) throw new NotFoundException('Lead was not found.');
    return lead;
  }

  async create(actor: AuthUser, dto: CreateLeadDto) {
    const ownerId =
      dto.ownerId === undefined
        ? actor.role === 'ADMIN'
          ? null
          : actor.id
        : dto.ownerId;
    await this.assertOwnerAllowed(actor, ownerId);
    if (dto.customerId) {
      await this.customersService.assertCustomerAccessible(actor, dto.customerId);
    }
    return this.prisma.lead.create({
      data: {
        title: dto.title.trim(),
        status: dto.status ?? LeadStatus.NEW,
        value: dto.value == null ? null : new Prisma.Decimal(dto.value),
        source: dto.source?.trim() || null,
        expectedAt: dto.expectedAt ? new Date(dto.expectedAt) : null,
        ownerId,
        customerId: dto.customerId ?? null,
      },
      select: leadSelect,
    });
  }

  async update(actor: AuthUser, leadId: string, dto: UpdateLeadDto) {
    await this.getById(actor, leadId);
    if (dto.ownerId !== undefined) {
      await this.assertOwnerAllowed(actor, dto.ownerId);
    }
    if (dto.customerId) {
      await this.customersService.assertCustomerAccessible(actor, dto.customerId);
    }
    const data: Prisma.LeadUpdateManyMutationInput = {
      ...(dto.title === undefined ? {} : { title: dto.title.trim() }),
      ...(dto.status === undefined ? {} : { status: dto.status }),
      ...(dto.value === undefined
        ? {}
        : { value: dto.value === null ? null : new Prisma.Decimal(dto.value) }),
      ...(dto.source === undefined ? {} : { source: dto.source?.trim() || null }),
      ...(dto.expectedAt === undefined
        ? {}
        : { expectedAt: dto.expectedAt ? new Date(dto.expectedAt) : null }),
      ...(dto.ownerId === undefined ? {} : { ownerId: dto.ownerId }),
      ...(dto.customerId === undefined ? {} : { customerId: dto.customerId }),
    };
    const updated = await this.prisma.lead.updateMany({
      where: {
        id: leadId,
        deletedAt: null,
        ...(await this.getScope(actor)),
      },
      data,
    });
    if (updated.count !== 1) throw new NotFoundException('Lead was not found.');
    return this.getById(actor, leadId);
  }

  async deactivate(actor: AuthUser, leadId: string): Promise<{ id: string }> {
    const updated = await this.prisma.lead.updateMany({
      where: {
        id: leadId,
        deletedAt: null,
        ...(await this.getScope(actor)),
      },
      data: { deletedAt: new Date() },
    });
    if (updated.count !== 1) throw new NotFoundException('Lead was not found.');
    return { id: leadId };
  }

  async getScope(actor: AuthUser): Promise<Prisma.LeadWhereInput> {
    if (actor.role === 'ADMIN') return {};
    const visibleOwnerIds =
      actor.role === 'EMPLOYEE' ? [actor.id] : await this.getTeamUserIds(actor.id);
    const relatedCustomerScope: Prisma.LeadWhereInput = {
      OR: [
        { customerId: null },
        { customer: { deletedAt: null, ownerId: { in: visibleOwnerIds } } },
      ],
    };
    return actor.role === 'EMPLOYEE'
      ? { AND: [{ ownerId: actor.id }, relatedCustomerScope] }
      : {
          OR: [
            {
              AND: [{ ownerId: { in: visibleOwnerIds } }, relatedCustomerScope],
            },
            {
              ownerId: null,
              customer: {
                deletedAt: null,
                ownerId: { in: visibleOwnerIds },
              },
            },
          ],
        };
  }

  private async getTeamUserIds(userId: string): Promise<string[]> {
    const memberships = await this.prisma.teamMember.findMany({
      where: { userId, team: { deletedAt: null } },
      select: { teamId: true },
    });
    const teamIds = memberships.map(({ teamId }) => teamId);
    if (teamIds.length === 0) return [userId];
    const members = await this.prisma.teamMember.findMany({
      where: {
        teamId: { in: teamIds },
        user: {
          status: UserStatus.ACTIVE,
          deletedAt: null,
          role: { code: { not: 'ADMIN' } },
        },
      },
      select: { userId: true },
    });
    return [...new Set([userId, ...members.map(({ userId: memberId }) => memberId)])];
  }

  private async assertOwnerAllowed(
    actor: AuthUser,
    ownerId: string | null | undefined,
  ): Promise<void> {
    if (ownerId === null || ownerId === undefined) {
      if (actor.role !== 'ADMIN') {
        throw new ForbiddenException(
          'Leads must be assigned within your access scope.',
        );
      }
      return;
    }
    if (actor.role === 'EMPLOYEE' && ownerId !== actor.id) {
      throw new ForbiddenException('Employees can assign leads only to themselves.');
    }
    const owner = await this.prisma.user.findFirst({
      where: {
        id: ownerId,
        status: UserStatus.ACTIVE,
        deletedAt: null,
        role: { code: { not: 'ADMIN' } },
        ...(actor.role === 'MANAGER'
          ? {
              teamMemberships: {
                some: {
                  team: {
                    deletedAt: null,
                    members: { some: { userId: actor.id } },
                  },
                },
              },
            }
          : {}),
      },
      select: { id: true },
    });
    if (!owner) {
      throw new ForbiddenException(
        'The selected owner is not available in your scope.',
      );
    }
  }
}
