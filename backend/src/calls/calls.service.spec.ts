import { CallStatus } from '@prisma/client';
import { AuthUser } from '../common/auth-user';
import { PrismaService } from '../prisma/prisma.service';
import { CompleteCallDto } from './dto/complete-call.dto';
import { TelephonyProvider } from './telephony-provider';
import { CallsService } from './calls.service';

describe('CallsService', () => {
  const employee: AuthUser = {
    id: 'employee-id',
    email: 'employee@example.test',
    role: 'EMPLOYEE',
  };

  it('ends an in-progress provider call without exposing its provider ID', async () => {
    const call = {
      id: 'call-id',
      agentId: employee.id,
      providerCallId: 'provider-call-id',
      status: CallStatus.IN_PROGRESS,
      startedAt: new Date(Date.now() - 5000),
    };
    const findFirst = jest.fn().mockResolvedValue(call);
    const updateMany = jest.fn().mockResolvedValue({ count: 1 });
    const findFirstOrThrow = jest.fn().mockResolvedValue({ id: call.id });
    const transactionCallNoteCreate = jest.fn();
    const prisma = {
      call: { findFirst, updateMany: jest.fn(), findFirstOrThrow },
      $transaction: jest.fn((callback: (transaction: unknown) => unknown) =>
        callback({
          call: { updateMany, findFirstOrThrow },
          callNote: { create: transactionCallNoteCreate },
        }),
      ),
    } as unknown as PrismaService;
    const telephony = {
      endCall: jest.fn().mockResolvedValue(undefined),
    } as unknown as TelephonyProvider;
    const customers = {} as never;
    const service = new CallsService(prisma, customers, telephony);

    await service.complete(employee, call.id, new CompleteCallDto());

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: call.id, deletedAt: null, agentId: employee.id },
        select: expect.objectContaining({ providerCallId: true }),
      }),
    );
    expect(telephony.endCall).toHaveBeenCalledWith(call.providerCallId);
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: call.id,
          agentId: employee.id,
          status: CallStatus.IN_PROGRESS,
          deletedAt: null,
        },
      }),
    );
  });
});
