import { hash } from 'bcryptjs';
import {
  CallDirection,
  CallStatus,
  Customer,
  PrismaClient,
  PresenceStatus,
} from '@prisma/client';

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const seedPassword = process.env.SEED_PASSWORD;
  if (!seedPassword || seedPassword.length < 12) {
    throw new Error('SEED_PASSWORD must be set to at least 12 characters.');
  }

  const passwordHash = await hash(seedPassword, 12);
  const roleRows = await Promise.all(
    [
      ['ADMIN', 'Administrator'],
      ['MANAGER', 'Manager'],
      ['EMPLOYEE', 'Employee'],
    ].map(([code, name]) =>
      prisma.role.upsert({
        where: { code },
        update: { name },
        create: { code, name },
      }),
    ),
  );
  const roleByCode = new Map(roleRows.map((role) => [role.code, role]));

  const teams = await Promise.all(
    ['Customer Success', 'Sales'].map((name) =>
      prisma.team.upsert({
        where: { name },
        update: {},
        create: { name },
      }),
    ),
  );

  const accounts = [
    {
      email: 'admin@connectcrm.local',
      firstName: 'Alex',
      lastName: 'Admin',
      roleCode: 'ADMIN',
    },
    {
      email: 'manager1@connectcrm.local',
      firstName: 'Morgan',
      lastName: 'Manager',
      roleCode: 'MANAGER',
    },
    {
      email: 'manager2@connectcrm.local',
      firstName: 'Riley',
      lastName: 'Manager',
      roleCode: 'MANAGER',
    },
    ...Array.from({ length: 6 }, (_, index) => ({
      email: `agent${index + 1}@connectcrm.local`,
      firstName: `Agent${index + 1}`,
      lastName: 'Example',
      roleCode: 'EMPLOYEE',
    })),
  ];

  const users = await Promise.all(
    accounts.map((account) => {
      const role = roleByCode.get(account.roleCode);
      if (!role) throw new Error(`Missing seeded role: ${account.roleCode}`);
      return prisma.user.upsert({
        where: { email: account.email },
        update: {
          firstName: account.firstName,
          lastName: account.lastName,
          roleId: role.id,
        },
        create: {
          email: account.email,
          firstName: account.firstName,
          lastName: account.lastName,
          passwordHash,
          roleId: role.id,
          presence: PresenceStatus.OFFLINE,
        },
      });
    }),
  );
  const userByEmail = new Map(users.map((user) => [user.email, user]));

  const managers = [
    userByEmail.get('manager1@connectcrm.local'),
    userByEmail.get('manager2@connectcrm.local'),
  ];
  const agents = Array.from({ length: 6 }, (_, index) =>
    userByEmail.get(`agent${index + 1}@connectcrm.local`),
  );
  if (managers.some((manager) => !manager) || agents.some((agent) => !agent)) {
    throw new Error('Seeded users were not available after upsert.');
  }

  for (const [index, team] of teams.entries()) {
    const manager = managers[index];
    if (!manager) throw new Error(`Missing manager for ${team.name}`);
    await prisma.teamMember.upsert({
      where: { teamId_userId: { teamId: team.id, userId: manager.id } },
      update: { isManager: true },
      create: { teamId: team.id, userId: manager.id, isManager: true },
    });
    for (const agent of agents.slice(index * 3, index * 3 + 3)) {
      if (!agent) throw new Error(`Missing agent for ${team.name}`);
      await prisma.teamMember.upsert({
        where: { teamId_userId: { teamId: team.id, userId: agent.id } },
        update: { isManager: false },
        create: { teamId: team.id, userId: agent.id },
      });
    }
  }

  const queues = await Promise.all(
    teams.map((team) =>
      prisma.queue.upsert({
        where: { name: `${team.name} Queue` },
        update: { teamId: team.id, isActive: true },
        create: { name: `${team.name} Queue`, teamId: team.id },
      }),
    ),
  );

  const dispositionData = [
    ['CONNECTED', 'Connected'],
    ['VOICEMAIL', 'Voicemail'],
    ['NO_ANSWER', 'No answer'],
    ['FOLLOW_UP', 'Follow-up required'],
    ['NOT_INTERESTED', 'Not interested'],
    ['RESOLVED', 'Resolved'],
  ];
  const dispositions = await Promise.all(
    dispositionData.map(([code, label]) =>
      prisma.callDisposition.upsert({
        where: { code },
        update: { label, isActive: true },
        create: { code, label },
      }),
    ),
  );

  const qaForm = await prisma.qaForm.upsert({
    where: { name: 'Standard Call Review' },
    update: { isActive: true },
    create: {
      name: 'Standard Call Review',
      description: 'Starter call-quality scorecard.',
    },
  });
  for (const [sortOrder, prompt] of [
    'Introduced themselves and verified the customer.',
    'Listened actively and showed empathy.',
    'Resolved the request or agreed on a clear next step.',
  ].entries()) {
    await prisma.qaFormQuestion.upsert({
      where: { formId_sortOrder: { formId: qaForm.id, sortOrder } },
      update: { prompt, maxScore: 5 },
      create: { formId: qaForm.id, prompt, maxScore: 5, sortOrder },
    });
  }

  const customers: Customer[] = [];
  for (let index = 0; index < 50; index += 1) {
    const owner = agents[index % agents.length];
    if (!owner) throw new Error('Customer seed owner is missing.');
    const email = `customer${String(index + 1).padStart(2, '0')}@example.test`;
    const customer = await prisma.customer.findFirst({ where: { email } });
    const data = {
      firstName: `Customer${index + 1}`,
      lastName: ['Taylor', 'Jordan', 'Casey', 'Avery', 'Quinn'][index % 5],
      email,
      phone: `+1555${String(index + 1).padStart(7, '0')}`,
      company: `Example Company ${Math.floor(index / 5) + 1}`,
      ownerId: owner.id,
      consentRecorded: index % 2 === 0,
      tags: index % 2 === 0 ? ['sample', 'priority'] : ['sample'],
    };
    customers.push(
      customer
        ? await prisma.customer.update({ where: { id: customer.id }, data })
        : await prisma.customer.create({ data }),
    );
  }

  const now = new Date();
  const callRows = Array.from({ length: 200 }, (_, index) => {
    const agent = agents[index % agents.length];
    const customer = customers[index % customers.length];
    const disposition = dispositions[index % dispositions.length];
    if (!agent || !customer || !disposition) {
      throw new Error('Missing related data while preparing sample calls.');
    }
    const startedAt = new Date(now.getTime() - (199 - index) * 60_000);
    const durationSeconds = 120 + ((index * 37) % 600);
    return {
      agentId: agent.id,
      customerId: customer.id,
      queueId: queues[index % queues.length]?.id,
      dispositionId: disposition.id,
      direction: index % 2 === 0 ? CallDirection.INBOUND : CallDirection.OUTBOUND,
      status: CallStatus.COMPLETED,
      startedAt,
      endedAt: new Date(startedAt.getTime() + durationSeconds * 1000),
      durationSeconds,
      recordingConsent: customer.consentRecorded,
      providerCallId: `seed-call-${String(index + 1).padStart(4, '0')}`,
    };
  });
  await prisma.call.createMany({ data: callRows, skipDuplicates: true });
}

main()
  .catch((error: unknown) => {
    console.error('Database seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
