import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import ExcelJS from 'exceljs';
import { AuthUser } from '../common/auth-user';
import { ROLES_KEY } from '../common/roles.decorator';
import { LeadsService } from '../leads/leads.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  LeadReportData,
  renderLeadReportPdf,
  renderLeadReportXlsx,
} from './lead-report.renderers';
import { ReportsController } from './reports.controller';
import { LEAD_REPORT_EXPORT_LIMIT, ReportsService } from './reports.service';

const manager: AuthUser = {
  id: 'manager-id',
  email: 'manager@example.test',
  role: 'MANAGER',
};
const managerScope = { ownerId: { in: ['manager-id', 'agent-id'] } };

function group(
  ownerId: string | null,
  status: string,
  count: number,
  value: string | null,
) {
  return {
    ownerId,
    status,
    _count: { _all: count },
    _sum: { value: value === null ? null : new Prisma.Decimal(value) },
  };
}

function createService(groups: ReturnType<typeof group>[] = []) {
  const groupBy = jest.fn().mockResolvedValue(groups);
  const findMany = jest.fn().mockResolvedValue([]);
  const prisma = {
    lead: { groupBy, findMany },
    user: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ id: 'agent-id', firstName: 'Asha', lastName: 'Rao' }]),
      findUnique: jest.fn().mockResolvedValue(null),
    },
  } as unknown as PrismaService;
  const leads = {
    getScope: jest.fn().mockResolvedValue(managerScope),
  } as unknown as LeadsService;
  return { service: new ReportsService(prisma, leads), groupBy, findMany };
}

const sampleReport: LeadReportData = {
  summary: {
    totalLeads: 1,
    totalValue: 1500.5,
    openValue: 0,
    wonValue: 1500.5,
    winRate: 1,
    byStatus: [{ status: 'WON', count: 1, value: 1500.5 }],
    byOwner: [
      {
        ownerId: 'agent-id',
        ownerName: 'Asha Rao',
        count: 1,
        value: 1500.5,
        wonCount: 1,
        lostCount: 0,
        winRate: 1,
      },
    ],
  },
  rows: [
    {
      id: 'lead-id',
      title: '=HYPERLINK("http://example.test")',
      status: 'WON',
      value: 1500.5,
      source: 'Referral',
      ownerName: 'Asha Rao',
      customerName: 'Ravi Kumar',
      company: null,
      expectedAt: null,
      createdAt: new Date('2026-11-03T20:00:00Z'),
    },
  ],
  generatedAt: new Date('2026-11-04T06:00:00Z'),
  generatedBy: 'manager@example.test',
  scopeLabel: 'Own team(s)',
  filters: [],
  timeZone: 'Asia/Kolkata',
};

describe('ReportsController', () => {
  it('allows only administrators and managers', () => {
    expect(Reflect.getMetadata(ROLES_KEY, ReportsController)).toEqual([
      'ADMIN',
      'MANAGER',
    ]);
  });
});

describe('ReportsService', () => {
  it('applies the lead scope and filters to every query', async () => {
    const { service, groupBy, findMany } = createService();

    await service.getLeadReport(manager, {
      status: 'WON',
      ownerId: 'agent-id',
      createdFrom: '2026-11-01T00:00:00.000Z',
    });

    const where = groupBy.mock.calls[0][0].where;
    expect(where.AND).toContainEqual({ deletedAt: null });
    expect(where.AND).toContainEqual(managerScope);
    expect(where.AND).toContainEqual({ status: 'WON' });
    expect(where.AND).toContainEqual({ ownerId: 'agent-id' });
    expect(where.AND).toContainEqual({
      createdAt: { gte: new Date('2026-11-01T00:00:00.000Z') },
    });
    expect(findMany.mock.calls[0][0].where).toEqual(where);
  });

  it('rolls grouped leads up by stage and owner', async () => {
    const { service } = createService([
      group('agent-id', 'WON', 2, '100.10'),
      group('agent-id', 'LOST', 1, '50.00'),
      group('agent-id', 'NEW', 3, '0.20'),
      group(null, 'NEW', 1, null),
    ]);

    const { summary } = await service.getLeadReport(manager, {});

    expect(summary.totalLeads).toBe(7);
    expect(summary.totalValue).toBe(150.3);
    expect(summary.openValue).toBe(0.2);
    expect(summary.wonValue).toBe(100.1);
    expect(summary.winRate).toBeCloseTo(2 / 3);
    expect(summary.byStatus.map(({ status }) => status)).toEqual([
      'NEW',
      'CONTACTED',
      'QUALIFIED',
      'PROPOSAL',
      'WON',
      'LOST',
    ]);
    expect(summary.byOwner).toEqual([
      expect.objectContaining({
        ownerName: 'Asha Rao',
        count: 6,
        value: 150.3,
        wonCount: 2,
      }),
      expect.objectContaining({
        ownerName: 'Unassigned',
        count: 1,
        value: 0,
        winRate: null,
      }),
    ]);
  });

  it('rejects an inverted date range', async () => {
    const { service } = createService();
    await expect(
      service.getLeadReport(manager, {
        createdFrom: '2026-11-02T00:00:00.000Z',
        createdTo: '2026-11-01T00:00:00.000Z',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses exports over the row limit instead of truncating', async () => {
    const { service, findMany } = createService([
      group('agent-id', 'NEW', LEAD_REPORT_EXPORT_LIMIT + 1, '1.00'),
    ]);
    await expect(
      service.exportLeadReport(manager, { format: 'pdf' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('names the exported file after its format', async () => {
    const { service } = createService();
    const file = await service.exportLeadReport(manager, { format: 'xlsx' });
    expect(file.fileName).toMatch(/^lead-report-\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(file.contentType).toContain('spreadsheetml');
  });
});

describe('lead report renderers', () => {
  it('renders a PDF document', async () => {
    const pdf = await renderLeadReportPdf(sampleReport);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('renders a PDF with no leads', async () => {
    const pdf = await renderLeadReportPdf({
      ...sampleReport,
      rows: [],
      summary: { ...sampleReport.summary, byOwner: [] },
    });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('renders a worksheet with typed cells and inert text', async () => {
    const workbook = new ExcelJS.Workbook();
    const content = await renderLeadReportXlsx(sampleReport);
    await workbook.xlsx.load(content as unknown as ExcelJS.Buffer);
    const row = workbook.getWorksheet('Leads')!.getRow(2);

    // Lead titles are user-entered: they must stay text, never become formulas.
    expect(row.getCell(1).type).toBe(ExcelJS.ValueType.String);
    expect(row.getCell(1).value).toBe('=HYPERLINK("http://example.test")');
    expect(row.getCell(3).value).toBe(1500.5);
    // 2026-11-03T20:00Z is already 4 November in Asia/Kolkata.
    expect(row.getCell(9).value).toEqual(new Date('2026-11-04T00:00:00Z'));
  });
});
