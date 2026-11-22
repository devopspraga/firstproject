import 'reflect-metadata';
import { AuthUser } from '../common/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { CustomersService } from '../customers/customers.service';
import { LeadQueryDto } from './dto/lead-query.dto';
import { LeadsService } from './leads.service';

describe('LeadsService', () => {
  const employee: AuthUser = {
    id: 'employee-id',
    email: 'employee@example.test',
    role: 'EMPLOYEE',
  };

  function createService() {
    const findMany = jest.fn().mockResolvedValue([]);
    const count = jest.fn().mockResolvedValue(0);
    const transaction = jest
      .fn()
      .mockImplementation((operations: Promise<unknown>[]) => Promise.all(operations));
    const prisma = {
      lead: { findMany, count },
      $transaction: transaction,
    } as unknown as PrismaService;
    const customers = {
      assertCustomerAccessible: jest.fn().mockResolvedValue(undefined),
    } as unknown as CustomersService;
    return {
      service: new LeadsService(prisma, customers),
      findMany,
      count,
    };
  }

  it('limits employee lead lists to assigned leads and assigned customers', async () => {
    const { service, findMany, count } = createService();
    const query = Object.assign(new LeadQueryDto(), {
      page: 1,
      limit: 20,
      status: 'NEW',
    });

    await service.list(employee, query);

    const where = findMany.mock.calls[0][0].where;
    expect(where.AND[1].AND).toContainEqual({ ownerId: employee.id });
    expect(where.AND).toContainEqual({ status: 'NEW' });
    expect(where.AND[1].AND[1]).toEqual({
      OR: [
        { customerId: null },
        { customer: { deletedAt: null, ownerId: { in: [employee.id] } } },
      ],
    });
    expect(count).toHaveBeenCalledWith({ where });
  });
});
