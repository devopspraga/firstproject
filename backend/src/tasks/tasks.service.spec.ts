import 'reflect-metadata';
import { AuthUser } from '../common/auth-user';
import { CallsService } from '../calls/calls.service';
import { CustomersService } from '../customers/customers.service';
import { PrismaService } from '../prisma/prisma.service';
import { TaskQueryDto } from './dto/task-query.dto';
import { TasksService } from './tasks.service';

describe('TasksService', () => {
  const employee: AuthUser = {
    id: 'employee-id',
    email: 'employee@example.test',
    role: 'EMPLOYEE',
  };

  it('limits employee task lists to assigned tasks and visible related records', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const count = jest.fn().mockResolvedValue(0);
    const prisma = {
      task: { findMany, count },
      $transaction: jest
        .fn()
        .mockImplementation((operations: Promise<unknown>[]) =>
          Promise.all(operations),
        ),
    } as unknown as PrismaService;
    const customers = {} as CustomersService;
    const calls = {} as CallsService;
    const service = new TasksService(prisma, customers, calls);

    await service.list(employee, new TaskQueryDto());

    const scope = findMany.mock.calls[0][0].where.AND[1];
    expect(scope.AND).toContainEqual({ assigneeId: { in: [employee.id] } });
    expect(scope.AND).toContainEqual({
      OR: [
        { customerId: null },
        { customer: { deletedAt: null, ownerId: { in: [employee.id] } } },
      ],
    });
    expect(scope.AND).toContainEqual({
      OR: [
        { callId: null },
        { call: { deletedAt: null, agentId: { in: [employee.id] } } },
      ],
    });
    expect(count).toHaveBeenCalledWith({ where: findMany.mock.calls[0][0].where });
  });

  it('rejects employee task assignment to another user', async () => {
    const findFirst = jest.fn();
    const prisma = {
      user: { findFirst },
    } as unknown as PrismaService;
    const service = new TasksService(
      prisma,
      {} as CustomersService,
      {} as CallsService,
    );

    await expect(
      service.create(employee, {
        title: 'Follow up',
        assigneeId: 'another-employee-id',
      }),
    ).rejects.toThrow('Employees can assign tasks only to themselves.');
    expect(findFirst).not.toHaveBeenCalled();
  });
});
