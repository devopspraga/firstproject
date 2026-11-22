import { Injectable, Logger } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import { LeadStatus, TaskStatus } from '@prisma/client';
import { CallsService } from '../calls/calls.service';
import { AuthUser } from '../common/auth-user';
import { CustomersService } from '../customers/customers.service';
import { LeadsService } from '../leads/leads.service';
import { PrismaService } from '../prisma/prisma.service';
import { TasksService } from '../tasks/tasks.service';
import { AiToolOutcome } from './ai.service';

/**
 * Read-only tools for the CRM assistant. Every query is restricted by the same
 * per-role scope the REST endpoints use, plus a soft-delete filter.
 *
 * `strict: true` makes the API return schema-valid input; numeric ranges are
 * not expressible in strict schemas, so they are clamped in `run()`.
 */
export const CHAT_TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: 'get_followups',
    description:
      'List open or in-progress follow-up tasks visible to the current user that are overdue or due ' +
      'within the given number of days. Dates are in UTC.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        days_ahead: {
          type: 'integer',
          description:
            '0 = overdue and due today, 1 = also tomorrow, and so on (max 30). Use 1 if unsure.',
        },
      },
      required: ['days_ahead'],
      additionalProperties: false,
    },
  },
  {
    name: 'search_customers',
    description:
      'Search customers visible to the current user by name, company, phone, or email. ' +
      'Every word must match. Returns up to 10 matches with their ids.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Name, company, phone, or email (max 100 characters).',
        },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_stale_leads',
    description:
      'List leads visible to the current user that are not WON or LOST and have not been updated ' +
      'for at least the given number of days.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        days: {
          type: 'integer',
          description: 'Minimum days without updates (1-365). Use 7 if unsure.',
        },
      },
      required: ['days'],
      additionalProperties: false,
    },
  },
  {
    name: 'get_customer_history',
    description:
      'Get the 5 most recent notes and 5 most recent calls for one customer. ' +
      'Takes a customer id from search_customers.',
    strict: true,
    input_schema: {
      type: 'object',
      properties: {
        customer_id: { type: 'string', format: 'uuid' },
      },
      required: ['customer_id'],
      additionalProperties: false,
    },
  },
];

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 86_400_000;
const NOTE_PREVIEW_CHARS = 1000;

class ToolInputError extends Error {}

function readInt(
  input: Record<string, unknown>,
  key: string,
  min: number,
  max: number,
): number {
  const value = input[key];
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new ToolInputError(`"${key}" must be an integer.`);
  }
  return Math.min(Math.max(value, min), max);
}

function readString(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  if (typeof value !== 'string' || !value.trim()) {
    throw new ToolInputError(`"${key}" must be a non-empty string.`);
  }
  return value.trim();
}

@Injectable()
export class ChatTools {
  private readonly logger = new Logger(ChatTools.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly customersService: CustomersService,
    private readonly leadsService: LeadsService,
    private readonly tasksService: TasksService,
    private readonly callsService: CallsService,
  ) {}

  /** Never throws: failures come back as `isError` results the model can read. */
  async run(name: string, rawInput: unknown, user: AuthUser): Promise<AiToolOutcome> {
    const input =
      rawInput && typeof rawInput === 'object'
        ? (rawInput as Record<string, unknown>)
        : {};
    try {
      const output = await this.dispatch(name, input, user);
      return { content: JSON.stringify(output) };
    } catch (error) {
      if (error instanceof ToolInputError)
        return { content: error.message, isError: true };
      this.logger.error(`Tool ${name} failed`, error as Error);
      return {
        content: 'The tool failed. Tell the user the data could not be loaded.',
        isError: true,
      };
    }
  }

  private async dispatch(
    name: string,
    input: Record<string, unknown>,
    user: AuthUser,
  ): Promise<unknown> {
    switch (name) {
      case 'get_followups':
        return this.getFollowups(user, readInt(input, 'days_ahead', 0, 30));
      case 'search_customers':
        return this.searchCustomers(user, readString(input, 'query').slice(0, 100));
      case 'get_stale_leads':
        return this.getStaleLeads(user, readInt(input, 'days', 1, 365));
      case 'get_customer_history': {
        const customerId = readString(input, 'customer_id');
        if (!UUID_PATTERN.test(customerId)) {
          throw new ToolInputError(
            '"customer_id" must be a customer id from search_customers.',
          );
        }
        return this.getCustomerHistory(user, customerId);
      }
      default:
        throw new ToolInputError(`Unknown tool: ${name}`);
    }
  }

  private async getFollowups(user: AuthUser, daysAhead: number) {
    const end = new Date();
    end.setUTCDate(end.getUTCDate() + daysAhead);
    end.setUTCHours(23, 59, 59, 999);
    return this.prisma.task.findMany({
      where: {
        AND: [
          { deletedAt: null },
          await this.tasksService.getScope(user),
          { status: { in: [TaskStatus.OPEN, TaskStatus.IN_PROGRESS] } },
          { dueAt: { lte: end } },
        ],
      },
      orderBy: { dueAt: 'asc' },
      take: 25,
      select: {
        id: true,
        title: true,
        status: true,
        dueAt: true,
        customer: { select: { id: true, firstName: true, lastName: true } },
      },
    });
  }

  private async searchCustomers(user: AuthUser, query: string) {
    const words = query.split(/\s+/).filter(Boolean).slice(0, 5);
    return this.prisma.customer.findMany({
      where: {
        AND: [
          { deletedAt: null },
          await this.customersService.getScope(user),
          ...words.map((word) => ({
            OR: [
              { firstName: { contains: word, mode: 'insensitive' as const } },
              { lastName: { contains: word, mode: 'insensitive' as const } },
              { company: { contains: word, mode: 'insensitive' as const } },
              { email: { contains: word, mode: 'insensitive' as const } },
              { phone: { contains: word } },
            ],
          })),
        ],
      },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      take: 10,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        company: true,
        email: true,
        phone: true,
      },
    });
  }

  private async getStaleLeads(user: AuthUser, days: number) {
    const cutoff = new Date(Date.now() - days * DAY_MS);
    return this.prisma.lead.findMany({
      where: {
        AND: [
          { deletedAt: null },
          await this.leadsService.getScope(user),
          { status: { notIn: [LeadStatus.WON, LeadStatus.LOST] } },
          { updatedAt: { lt: cutoff } },
        ],
      },
      orderBy: { updatedAt: 'asc' },
      take: 25,
      select: {
        id: true,
        title: true,
        status: true,
        value: true,
        updatedAt: true,
        customer: { select: { id: true, firstName: true, lastName: true } },
      },
    });
  }

  private async getCustomerHistory(user: AuthUser, customerId: string) {
    const [customerScope, callScope] = await Promise.all([
      this.customersService.getScope(user),
      this.callsService.getScope(user),
    ]);
    const customer = await this.prisma.customer.findFirst({
      where: { AND: [{ id: customerId, deletedAt: null }, customerScope] },
      select: {
        firstName: true,
        lastName: true,
        company: true,
        notes: {
          where: { deletedAt: null },
          orderBy: { createdAt: 'desc' },
          take: 5,
          select: { body: true, createdAt: true },
        },
        calls: {
          where: { AND: [{ deletedAt: null }, callScope] },
          orderBy: { startedAt: 'desc' },
          take: 5,
          select: {
            direction: true,
            status: true,
            startedAt: true,
            durationSeconds: true,
            disposition: { select: { label: true } },
          },
        },
      },
    });
    if (!customer) throw new ToolInputError('Customer not found or not accessible.');
    return {
      ...customer,
      notes: customer.notes.map((note) => ({
        createdAt: note.createdAt,
        body:
          note.body.length > NOTE_PREVIEW_CHARS
            ? `${note.body.slice(0, NOTE_PREVIEW_CHARS)}…`
            : note.body,
      })),
    };
  }
}
