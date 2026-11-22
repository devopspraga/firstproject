import { CallsService } from '../calls/calls.service';
import { AuthUser } from '../common/auth-user';
import { CustomersService } from '../customers/customers.service';
import { LeadsService } from '../leads/leads.service';
import { PrismaService } from '../prisma/prisma.service';
import { TasksService } from '../tasks/tasks.service';
import { CHAT_TOOLS, ChatTools } from './chat.tools';

describe('ChatTools', () => {
  const employee: AuthUser = {
    id: 'employee-id',
    email: 'e@example.test',
    role: 'EMPLOYEE',
  };
  const customerScope = { ownerId: 'employee-id' };
  const taskScope = { assigneeId: { in: ['employee-id'] } };
  const leadScope = { ownerId: 'employee-id' };
  const callScope = { agentId: 'employee-id' };
  const customerId = '6f1c2b1e-8a4d-4c3b-9f2e-1a2b3c4d5e6f';

  function createTools() {
    const prisma = {
      task: { findMany: jest.fn().mockResolvedValue([]) },
      customer: {
        findMany: jest.fn().mockResolvedValue([]),
        findFirst: jest.fn().mockResolvedValue(null),
      },
      lead: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const scoped = (scope: object) => ({
      getScope: jest.fn().mockResolvedValue(scope),
    });
    const tools = new ChatTools(
      prisma as unknown as PrismaService,
      scoped(customerScope) as unknown as CustomersService,
      scoped(leadScope) as unknown as LeadsService,
      scoped(taskScope) as unknown as TasksService,
      scoped(callScope) as unknown as CallsService,
    );
    return { tools, prisma };
  }

  it('declares strict schemas that forbid extra properties', () => {
    for (const tool of CHAT_TOOLS) {
      expect(tool.strict).toBe(true);
      expect(tool.input_schema.additionalProperties).toBe(false);
    }
  });

  it('scopes follow-ups to the caller and excludes deleted tasks', async () => {
    const { tools, prisma } = createTools();
    await tools.run('get_followups', { days_ahead: 1 }, employee);
    const where = prisma.task.findMany.mock.calls[0][0].where;
    expect(where.AND).toEqual(expect.arrayContaining([{ deletedAt: null }, taskScope]));
  });

  it('clamps out-of-range day counts', async () => {
    const { tools, prisma } = createTools();
    const before = Date.now();
    await tools.run('get_stale_leads', { days: -50 }, employee);
    const where = prisma.lead.findMany.mock.calls[0][0].where;
    const cutoff: Date = where.AND[3].updatedAt.lt;
    expect(before - cutoff.getTime()).toBeGreaterThanOrEqual(86_400_000 - 1000);
    expect(where.AND).toEqual(expect.arrayContaining([{ deletedAt: null }, leadScope]));
  });

  it('requires every search word to match within the caller scope', async () => {
    const { tools, prisma } = createTools();
    await tools.run('search_customers', { query: '  Jane   Acme ' }, employee);
    const where = prisma.customer.findMany.mock.calls[0][0].where;
    expect(where.AND.slice(0, 2)).toEqual([{ deletedAt: null }, customerScope]);
    expect(where.AND).toHaveLength(4);
  });

  it('rejects a malformed customer id without querying', async () => {
    const { tools, prisma } = createTools();
    await expect(
      tools.run('get_customer_history', { customer_id: 'not-a-uuid' }, employee),
    ).resolves.toEqual(expect.objectContaining({ isError: true }));
    expect(prisma.customer.findFirst).not.toHaveBeenCalled();
  });

  it('scopes customer history and its calls, and truncates long notes', async () => {
    const { tools, prisma } = createTools();
    prisma.customer.findFirst.mockResolvedValue({
      firstName: 'Jane',
      lastName: 'Doe',
      company: null,
      notes: [{ body: 'x'.repeat(1500), createdAt: new Date(0) }],
      calls: [],
    });
    const outcome = await tools.run(
      'get_customer_history',
      { customer_id: customerId },
      employee,
    );
    const args = prisma.customer.findFirst.mock.calls[0][0];
    expect(args.where.AND).toEqual([
      { id: customerId, deletedAt: null },
      customerScope,
    ]);
    expect(args.select.calls.where.AND).toEqual([{ deletedAt: null }, callScope]);
    expect(args.select.notes.where).toEqual({ deletedAt: null });
    expect(outcome.isError).toBeUndefined();
    expect(JSON.parse(outcome.content).notes[0].body).toHaveLength(1001);
  });

  it('reports an inaccessible customer as an error result', async () => {
    const { tools } = createTools();
    await expect(
      tools.run('get_customer_history', { customer_id: customerId }, employee),
    ).resolves.toEqual({
      content: 'Customer not found or not accessible.',
      isError: true,
    });
  });

  it('turns unknown tools and database failures into error results', async () => {
    const { tools, prisma } = createTools();
    await expect(tools.run('drop_tables', {}, employee)).resolves.toEqual(
      expect.objectContaining({ isError: true }),
    );
    prisma.task.findMany.mockRejectedValue(new Error('db down'));
    const outcome = await tools.run('get_followups', { days_ahead: 0 }, employee);
    expect(outcome.isError).toBe(true);
    expect(outcome.content).not.toContain('db down');
  });
});
