import { NotFoundException } from '@nestjs/common';
import { AuthUser } from '../common/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { CustomerQueryDto } from './dto/customer-query.dto';
import { CustomersService } from './customers.service';

describe('CustomersService', () => {
  const employee: AuthUser = {
    id: 'employee-id',
    email: 'employee@example.test',
    role: 'EMPLOYEE',
  };

  function createService(findFirstResult: object | null = null) {
    const findMany = jest.fn().mockResolvedValue([]);
    const findFirst = jest.fn().mockResolvedValue(findFirstResult);
    const count = jest.fn().mockResolvedValue(0);
    const transaction = jest
      .fn()
      .mockImplementation((operations: Promise<unknown>[]) => Promise.all(operations));
    const prisma = {
      customer: { findMany, findFirst, count },
      $transaction: transaction,
    } as unknown as PrismaService;
    return {
      service: new CustomersService(prisma),
      findMany,
      findFirst,
      count,
      transaction,
    };
  }

  it('limits employee customer lists and counts to their own records', async () => {
    const { service, findMany, count } = createService();
    const query = Object.assign(new CustomerQueryDto(), {
      page: 1,
      limit: 20,
      search: 'northwind',
    });

    await service.list(employee, query);

    const where = findMany.mock.calls[0][0].where;
    expect(where.AND).toContainEqual({ ownerId: employee.id });
    expect(where.AND).toContainEqual({
      OR: expect.arrayContaining([
        { firstName: { contains: 'northwind', mode: 'insensitive' } },
      ]),
    });
    expect(count).toHaveBeenCalledWith({ where });
  });

  it('returns not found rather than exposing another employee customer', async () => {
    const { service, findFirst } = createService();

    await expect(service.getById(employee, 'foreign-customer-id')).rejects.toThrow(
      NotFoundException,
    );
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'foreign-customer-id',
          ownerId: employee.id,
        }),
      }),
    );
  });
});
