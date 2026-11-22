import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, TaskStatus, UserStatus } from '@prisma/client';
import { AuthUser } from '../common/auth-user';
import { CallsService } from '../calls/calls.service';
import { CustomersService } from '../customers/customers.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateTaskDto } from './dto/create-task.dto';
import { TaskQueryDto } from './dto/task-query.dto';
import { UpdateTaskDto } from './dto/update-task.dto';

const taskSelect = {
  id: true,
  title: true,
  description: true,
  status: true,
  dueAt: true,
  completedAt: true,
  createdAt: true,
  updatedAt: true,
  assignee: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      role: { select: { code: true } },
    },
  },
  customer: {
    select: { id: true, firstName: true, lastName: true, company: true },
  },
  call: {
    select: {
      id: true,
      direction: true,
      startedAt: true,
      customer: {
        select: { id: true, firstName: true, lastName: true },
      },
    },
  },
} satisfies Prisma.TaskSelect;

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly customersService: CustomersService,
    private readonly callsService: CallsService,
  ) {}

  async list(actor: AuthUser, query: TaskQueryDto) {
    const filters: Prisma.TaskWhereInput[] = [
      { deletedAt: null },
      await this.getScope(actor),
    ];
    if (query.status) filters.push({ status: query.status });
    if (query.assigneeId) filters.push({ assigneeId: query.assigneeId });
    if (query.customerId) filters.push({ customerId: query.customerId });
    if (query.overdue === 'true') {
      filters.push({
        dueAt: { lt: new Date() },
        status: { in: [TaskStatus.OPEN, TaskStatus.IN_PROGRESS] },
      });
    }
    if (query.search) {
      filters.push({
        OR: [
          { title: { contains: query.search, mode: 'insensitive' } },
          { description: { contains: query.search, mode: 'insensitive' } },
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
    const where: Prisma.TaskWhereInput = { AND: filters };
    const orderBy: Prisma.TaskOrderByWithRelationInput =
      query.sort === 'title'
        ? { title: query.order ?? 'asc' }
        : query.sort === 'status'
          ? { status: query.order ?? 'asc' }
          : query.sort === 'updatedAt'
            ? { updatedAt: query.order ?? 'desc' }
            : { dueAt: query.order ?? 'asc' };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.task.findMany({
        where,
        select: taskSelect,
        orderBy,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.task.count({ where }),
    ]);
    return { data, page: query.page, limit: query.limit, total };
  }

  async getById(actor: AuthUser, taskId: string) {
    const task = await this.prisma.task.findFirst({
      where: {
        id: taskId,
        deletedAt: null,
        ...(await this.getScope(actor)),
      },
      select: taskSelect,
    });
    if (!task) throw new NotFoundException('Task was not found.');
    return task;
  }

  async create(actor: AuthUser, dto: CreateTaskDto) {
    const assigneeId = dto.assigneeId ?? actor.id;
    await this.assertAssigneeAllowed(actor, assigneeId);
    const relations = await this.validateRelations(actor, dto.customerId, dto.callId);
    const status = dto.status ?? TaskStatus.OPEN;
    return this.prisma.task.create({
      data: {
        title: dto.title.trim(),
        description: dto.description?.trim() || null,
        status,
        dueAt: dto.dueAt ? new Date(dto.dueAt) : null,
        completedAt: status === TaskStatus.COMPLETED ? new Date() : null,
        assigneeId,
        customerId: relations.customerId,
        callId: dto.callId ?? null,
      },
      select: taskSelect,
    });
  }

  async update(actor: AuthUser, taskId: string, dto: UpdateTaskDto) {
    const current = await this.getById(actor, taskId);
    if (dto.assigneeId !== undefined) {
      await this.assertAssigneeAllowed(actor, dto.assigneeId);
    }
    const customerId =
      dto.customerId === undefined ? (current.customer?.id ?? null) : dto.customerId;
    const callId = dto.callId === undefined ? (current.call?.id ?? null) : dto.callId;
    const relations = await this.validateRelations(actor, customerId, callId);
    const status = dto.status ?? current.status;
    const updated = await this.prisma.task.updateMany({
      where: {
        id: taskId,
        deletedAt: null,
        ...(await this.getScope(actor)),
      },
      data: {
        ...(dto.title === undefined ? {} : { title: dto.title.trim() }),
        ...(dto.description === undefined
          ? {}
          : { description: dto.description?.trim() || null }),
        ...(dto.status === undefined ? {} : { status }),
        ...(dto.dueAt === undefined
          ? {}
          : { dueAt: dto.dueAt ? new Date(dto.dueAt) : null }),
        ...(dto.assigneeId === undefined ? {} : { assigneeId: dto.assigneeId }),
        customerId: relations.customerId,
        callId,
        ...(dto.status === undefined
          ? {}
          : {
              completedAt:
                status === TaskStatus.COMPLETED
                  ? (current.completedAt ?? new Date())
                  : null,
            }),
      },
    });
    if (updated.count !== 1) throw new NotFoundException('Task was not found.');
    return this.getById(actor, taskId);
  }

  async deactivate(actor: AuthUser, taskId: string): Promise<{ id: string }> {
    const updated = await this.prisma.task.updateMany({
      where: {
        id: taskId,
        deletedAt: null,
        ...(await this.getScope(actor)),
      },
      data: { deletedAt: new Date() },
    });
    if (updated.count !== 1) throw new NotFoundException('Task was not found.');
    return { id: taskId };
  }

  private async validateRelations(
    actor: AuthUser,
    customerId?: string | null,
    callId?: string | null,
  ): Promise<{ customerId: string | null }> {
    let relatedCallCustomerId: string | null = null;
    if (customerId) {
      await this.customersService.assertCustomerAccessible(actor, customerId);
    }
    if (callId) {
      const call = await this.callsService.assertCallAccessible(actor, callId);
      relatedCallCustomerId = call.customerId;
      if (customerId && relatedCallCustomerId && customerId !== relatedCallCustomerId) {
        throw new BadRequestException(
          'The selected customer does not match the call customer.',
        );
      }
    }
    return {
      customerId: customerId ?? relatedCallCustomerId,
    };
  }

  private async assertAssigneeAllowed(
    actor: AuthUser,
    assigneeId: string,
  ): Promise<void> {
    if (actor.role === 'EMPLOYEE' && assigneeId !== actor.id) {
      throw new ForbiddenException('Employees can assign tasks only to themselves.');
    }
    const teamScope =
      actor.role === 'MANAGER' ? await this.getTeamUserIds(actor.id) : undefined;
    const assignee = await this.prisma.user.findFirst({
      where: {
        id: assigneeId,
        status: UserStatus.ACTIVE,
        deletedAt: null,
        role: { code: { not: 'ADMIN' } },
        ...(teamScope ? { id: { in: teamScope } } : {}),
      },
      select: { id: true },
    });
    if (!assignee) {
      throw new ForbiddenException(
        'The selected assignee is not available in your scope.',
      );
    }
  }

  async getScope(actor: AuthUser): Promise<Prisma.TaskWhereInput> {
    if (actor.role === 'ADMIN') return {};
    const visibleUserIds =
      actor.role === 'EMPLOYEE' ? [actor.id] : await this.getTeamUserIds(actor.id);
    return {
      AND: [
        { assigneeId: { in: visibleUserIds } },
        {
          OR: [
            { customerId: null },
            { customer: { deletedAt: null, ownerId: { in: visibleUserIds } } },
          ],
        },
        {
          OR: [
            { callId: null },
            { call: { deletedAt: null, agentId: { in: visibleUserIds } } },
          ],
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
    if (!teamIds.length) return [userId];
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
}
