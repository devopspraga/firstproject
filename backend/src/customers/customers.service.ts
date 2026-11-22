import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, UserStatus } from '@prisma/client';
import { AuthUser } from '../common/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { CreateCustomerContactDto } from './dto/create-customer-contact.dto';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { CreateCustomerNoteDto } from './dto/create-customer-note.dto';
import { CustomerDuplicateQueryDto } from './dto/customer-duplicate-query.dto';
import { CustomerQueryDto } from './dto/customer-query.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';

const customerListSelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  company: true,
  tags: true,
  consentRecorded: true,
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
} satisfies Prisma.CustomerSelect;

const customerDetailSelect = {
  ...customerListSelect,
  contacts: {
    where: { deletedAt: null },
    orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }],
    select: {
      id: true,
      type: true,
      value: true,
      label: true,
      isPrimary: true,
      createdAt: true,
    },
  },
  notes: {
    where: { deletedAt: null },
    orderBy: { createdAt: 'desc' },
    take: 25,
    select: {
      id: true,
      body: true,
      createdAt: true,
      author: { select: { id: true, firstName: true, lastName: true } },
    },
  },
} satisfies Prisma.CustomerSelect;

@Injectable()
export class CustomersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(actor: AuthUser, query: CustomerQueryDto) {
    const scope = await this.getScope(actor);
    const filters: Prisma.CustomerWhereInput[] = [{ deletedAt: null }, scope];
    if (query.ownerId) filters.push({ ownerId: query.ownerId });
    if (query.tag) filters.push({ tags: { has: query.tag } });
    if (query.search) {
      filters.push({
        OR: [
          { firstName: { contains: query.search, mode: 'insensitive' } },
          { lastName: { contains: query.search, mode: 'insensitive' } },
          { email: { contains: query.search, mode: 'insensitive' } },
          { phone: { contains: query.search, mode: 'insensitive' } },
          { company: { contains: query.search, mode: 'insensitive' } },
        ],
      });
    }
    const where: Prisma.CustomerWhereInput = {
      AND: filters,
    };
    const orderBy: Prisma.CustomerOrderByWithRelationInput =
      query.sort === 'firstName'
        ? { firstName: query.order ?? 'asc' }
        : query.sort === 'email'
          ? { email: query.order ?? 'asc' }
          : query.sort === 'company'
            ? { company: query.order ?? 'asc' }
            : query.sort === 'createdAt'
              ? { createdAt: query.order ?? 'desc' }
              : { lastName: query.order ?? 'asc' };
    const [data, total] = await this.prisma.$transaction([
      this.prisma.customer.findMany({
        where,
        select: customerListSelect,
        orderBy,
        skip: (query.page - 1) * query.limit,
        take: query.limit,
      }),
      this.prisma.customer.count({ where }),
    ]);
    return { data, page: query.page, limit: query.limit, total };
  }

  async getById(actor: AuthUser, customerId: string) {
    const customer = await this.prisma.customer.findFirst({
      where: {
        id: customerId,
        deletedAt: null,
        ...(await this.getScope(actor)),
      },
      select: customerDetailSelect,
    });
    if (!customer) throw new NotFoundException('Customer was not found.');
    return customer;
  }

  async findDuplicates(actor: AuthUser, query: CustomerDuplicateQueryDto) {
    const matchingFields: Prisma.CustomerWhereInput[] = [];
    if (query.email?.trim()) {
      matchingFields.push({
        email: { equals: query.email.trim().toLowerCase(), mode: 'insensitive' },
      });
    }
    if (query.phone?.trim()) matchingFields.push({ phone: query.phone.trim() });
    if (matchingFields.length === 0) {
      throw new BadRequestException('Provide an email address or phone number.');
    }
    return this.prisma.customer.findMany({
      where: {
        AND: [
          { deletedAt: null },
          await this.getScope(actor),
          ...(query.excludeId ? [{ id: { not: query.excludeId } }] : []),
          { OR: matchingFields },
        ],
      },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        company: true,
      },
      take: 5,
      orderBy: { lastName: 'asc' },
    });
  }

  async create(actor: AuthUser, dto: CreateCustomerDto) {
    const ownerId =
      dto.ownerId === undefined
        ? actor.role === 'ADMIN'
          ? null
          : actor.id
        : dto.ownerId;
    await this.assertOwnerAllowed(actor, ownerId);
    return this.prisma.customer.create({
      data: {
        firstName: dto.firstName.trim(),
        lastName: dto.lastName.trim(),
        email: dto.email?.trim().toLowerCase() || null,
        phone: dto.phone?.trim() || null,
        company: dto.company?.trim() || null,
        tags: this.normalizeTags(dto.tags),
        consentRecorded: dto.consentRecorded ?? false,
        ownerId,
      },
      select: customerDetailSelect,
    });
  }

  async update(actor: AuthUser, customerId: string, dto: UpdateCustomerDto) {
    await this.getById(actor, customerId);
    if (dto.ownerId !== undefined) {
      await this.assertOwnerAllowed(actor, dto.ownerId);
    }
    const data: Prisma.CustomerUpdateManyMutationInput = {
      ...(dto.firstName === undefined ? {} : { firstName: dto.firstName.trim() }),
      ...(dto.lastName === undefined ? {} : { lastName: dto.lastName.trim() }),
      ...(dto.email === undefined
        ? {}
        : { email: dto.email?.trim().toLowerCase() || null }),
      ...(dto.phone === undefined ? {} : { phone: dto.phone?.trim() || null }),
      ...(dto.company === undefined ? {} : { company: dto.company?.trim() || null }),
      ...(dto.tags === undefined ? {} : { tags: this.normalizeTags(dto.tags) }),
      ...(dto.consentRecorded === undefined
        ? {}
        : { consentRecorded: dto.consentRecorded }),
      ...(dto.ownerId === undefined ? {} : { ownerId: dto.ownerId }),
    };
    const updated = await this.prisma.customer.updateMany({
      where: {
        id: customerId,
        deletedAt: null,
        ...(await this.getScope(actor)),
      },
      data,
    });
    if (updated.count !== 1) throw new NotFoundException('Customer was not found.');
    return this.getById(actor, customerId);
  }

  async deactivate(actor: AuthUser, customerId: string): Promise<{ id: string }> {
    const updated = await this.prisma.customer.updateMany({
      where: {
        id: customerId,
        deletedAt: null,
        ...(await this.getScope(actor)),
      },
      data: { deletedAt: new Date() },
    });
    if (updated.count !== 1) throw new NotFoundException('Customer was not found.');
    return { id: customerId };
  }

  async addNote(actor: AuthUser, customerId: string, dto: CreateCustomerNoteDto) {
    await this.getById(actor, customerId);
    return this.prisma.customerNote.create({
      data: { customerId, authorId: actor.id, body: dto.body.trim() },
      select: {
        id: true,
        body: true,
        createdAt: true,
        author: { select: { id: true, firstName: true, lastName: true } },
      },
    });
  }

  async addContact(actor: AuthUser, customerId: string, dto: CreateCustomerContactDto) {
    await this.getById(actor, customerId);
    return this.prisma.$transaction(async (transaction) => {
      if (dto.isPrimary) {
        await transaction.customerContact.updateMany({
          where: { customerId, deletedAt: null },
          data: { isPrimary: false },
        });
      }
      return transaction.customerContact.create({
        data: {
          customerId,
          type: dto.type.trim(),
          value: dto.value.trim(),
          label: dto.label?.trim(),
          isPrimary: dto.isPrimary ?? false,
        },
        select: {
          id: true,
          type: true,
          value: true,
          label: true,
          isPrimary: true,
          createdAt: true,
        },
      });
    });
  }

  async assertCustomerAccessible(actor: AuthUser, customerId: string): Promise<void> {
    const customer = await this.prisma.customer.findFirst({
      where: {
        id: customerId,
        deletedAt: null,
        ...(await this.getScope(actor)),
      },
      select: { id: true },
    });
    if (!customer) throw new NotFoundException('Customer was not found.');
  }

  async getScope(actor: AuthUser): Promise<Prisma.CustomerWhereInput> {
    if (actor.role === 'ADMIN') return {};
    if (actor.role === 'EMPLOYEE') return { ownerId: actor.id };
    const memberships = await this.prisma.teamMember.findMany({
      where: { userId: actor.id, team: { deletedAt: null } },
      select: { teamId: true },
    });
    const teamIds = memberships.map(({ teamId }) => teamId);
    const members = teamIds.length
      ? await this.prisma.teamMember.findMany({
          where: {
            teamId: { in: teamIds },
            user: {
              status: UserStatus.ACTIVE,
              deletedAt: null,
              role: { code: { not: 'ADMIN' } },
            },
          },
          select: { userId: true },
        })
      : [];
    return {
      ownerId: { in: [...new Set([actor.id, ...members.map(({ userId }) => userId)])] },
    };
  }

  private async assertOwnerAllowed(
    actor: AuthUser,
    ownerId: string | null | undefined,
  ): Promise<void> {
    if (ownerId === null || ownerId === undefined) {
      if (actor.role === 'EMPLOYEE' || actor.role === 'MANAGER') {
        throw new ForbiddenException(
          'Customers must be assigned within your access scope.',
        );
      }
      return;
    }
    if (actor.role === 'EMPLOYEE' && ownerId !== actor.id) {
      throw new ForbiddenException(
        'Employees can assign customers only to themselves.',
      );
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

  private normalizeTags(tags: string[] | undefined): string[] {
    return [...new Set((tags ?? []).map((tag) => tag.trim()).filter(Boolean))];
  }
}
