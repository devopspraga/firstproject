import { BadRequestException, Injectable } from '@nestjs/common';
import { LeadStatus, Prisma } from '@prisma/client';
import { AuthUser } from '../common/auth-user';
import { LeadsService } from '../leads/leads.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  LeadReportExportQueryDto,
  LeadReportFormat,
} from './dto/lead-report-export-query.dto';
import { LeadReportQueryDto } from './dto/lead-report-query.dto';
import {
  LeadReportData,
  LeadReportRow,
  LeadReportSummary,
  renderLeadReportPdf,
  renderLeadReportXlsx,
} from './lead-report.renderers';

export const LEAD_REPORT_EXPORT_LIMIT = 5000;
const PREVIEW_LIMIT = 10;

const statusOrder = Object.values(LeadStatus);
const contentTypes: Record<LeadReportFormat, string> = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

const reportRowSelect = {
  id: true,
  title: true,
  status: true,
  value: true,
  source: true,
  expectedAt: true,
  createdAt: true,
  owner: { select: { firstName: true, lastName: true } },
  customer: { select: { firstName: true, lastName: true, company: true } },
} satisfies Prisma.LeadSelect;

type ReportRowRecord = Prisma.LeadGetPayload<{ select: typeof reportRowSelect }>;

function winRate(won: number, lost: number): number | null {
  return won + lost === 0 ? null : won / (won + lost);
}

function toRow(record: ReportRowRecord): LeadReportRow {
  return {
    id: record.id,
    title: record.title,
    status: record.status,
    value: record.value === null ? null : record.value.toNumber(),
    source: record.source,
    ownerName: record.owner
      ? `${record.owner.firstName} ${record.owner.lastName}`
      : null,
    customerName: record.customer
      ? `${record.customer.firstName} ${record.customer.lastName}`
      : null,
    company: record.customer?.company ?? null,
    expectedAt: record.expectedAt,
    createdAt: record.createdAt,
  };
}

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly leadsService: LeadsService,
  ) {}

  async getLeadReport(actor: AuthUser, query: LeadReportQueryDto) {
    const where = await this.buildWhere(actor, query);
    const [summary, preview] = await Promise.all([
      this.summarize(where),
      this.prisma.lead.findMany({
        where,
        select: reportRowSelect,
        orderBy: { createdAt: 'desc' },
        take: PREVIEW_LIMIT,
      }),
    ]);
    return {
      summary,
      preview: preview.map(toRow),
      exportLimit: LEAD_REPORT_EXPORT_LIMIT,
    };
  }

  async exportLeadReport(actor: AuthUser, query: LeadReportExportQueryDto) {
    const where = await this.buildWhere(actor, query);
    const summary = await this.summarize(where);
    // Reject instead of truncating: a clipped report would disagree with its own totals.
    if (summary.totalLeads > LEAD_REPORT_EXPORT_LIMIT) {
      throw new BadRequestException(
        `This report has ${summary.totalLeads} leads; narrow the filters to ${LEAD_REPORT_EXPORT_LIMIT} or fewer to export it.`,
      );
    }
    const records = await this.prisma.lead.findMany({
      where,
      select: reportRowSelect,
      orderBy: { createdAt: 'desc' },
      take: LEAD_REPORT_EXPORT_LIMIT,
    });
    const generatedAt = new Date();
    const report: LeadReportData = {
      summary,
      rows: records.map(toRow),
      generatedAt,
      generatedBy: actor.email,
      scopeLabel: actor.role === 'ADMIN' ? 'All teams' : 'Own team(s)',
      filters: await this.describeFilters(query),
      timeZone: query.timeZone ?? 'UTC',
    };
    const content =
      query.format === 'pdf'
        ? await renderLeadReportPdf(report)
        : await renderLeadReportXlsx(report);
    const stamp = generatedAt.toISOString().slice(0, 10);
    return {
      content,
      contentType: contentTypes[query.format],
      fileName: `lead-report-${stamp}.${query.format}`,
    };
  }

  private async buildWhere(
    actor: AuthUser,
    query: LeadReportQueryDto,
  ): Promise<Prisma.LeadWhereInput> {
    const from = query.createdFrom ? new Date(query.createdFrom) : undefined;
    const to = query.createdTo ? new Date(query.createdTo) : undefined;
    if (from && to && from > to) {
      throw new BadRequestException(
        'The start date must be on or before the end date.',
      );
    }
    const filters: Prisma.LeadWhereInput[] = [
      { deletedAt: null },
      await this.leadsService.getScope(actor),
    ];
    if (query.status) filters.push({ status: query.status });
    if (query.ownerId) filters.push({ ownerId: query.ownerId });
    if (from || to) {
      filters.push({
        createdAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) },
      });
    }
    return { AND: filters };
  }

  private async summarize(where: Prisma.LeadWhereInput): Promise<LeadReportSummary> {
    const groups = await this.prisma.lead.groupBy({
      by: ['ownerId', 'status'],
      where,
      _count: { _all: true },
      _sum: { value: true },
    });
    const ownerIds = [
      ...new Set(groups.flatMap(({ ownerId }) => (ownerId ? [ownerId] : []))),
    ];
    const owners = ownerIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: ownerIds } },
          select: { id: true, firstName: true, lastName: true },
        })
      : [];
    const ownerNames = new Map(
      owners.map((owner) => [owner.id, `${owner.firstName} ${owner.lastName}`]),
    );

    const byStatus = new Map(
      statusOrder.map((status) => [
        status,
        { status, count: 0, value: new Prisma.Decimal(0) },
      ]),
    );
    const byOwner = new Map<
      string | null,
      { count: number; value: Prisma.Decimal; won: number; lost: number }
    >();
    for (const group of groups) {
      const sum = group._sum.value ?? new Prisma.Decimal(0);
      const status = byStatus.get(group.status)!;
      status.count += group._count._all;
      status.value = status.value.plus(sum);
      const owner = byOwner.get(group.ownerId) ?? {
        count: 0,
        value: new Prisma.Decimal(0),
        won: 0,
        lost: 0,
      };
      owner.count += group._count._all;
      owner.value = owner.value.plus(sum);
      if (group.status === LeadStatus.WON) owner.won += group._count._all;
      if (group.status === LeadStatus.LOST) owner.lost += group._count._all;
      byOwner.set(group.ownerId, owner);
    }

    const statuses = [...byStatus.values()];
    const totalValue = statuses.reduce(
      (sum, { value }) => sum.plus(value),
      new Prisma.Decimal(0),
    );
    const won = byStatus.get(LeadStatus.WON)!;
    const lost = byStatus.get(LeadStatus.LOST)!;
    return {
      totalLeads: statuses.reduce((sum, { count }) => sum + count, 0),
      totalValue: totalValue.toNumber(),
      openValue: totalValue.minus(won.value).minus(lost.value).toNumber(),
      wonValue: won.value.toNumber(),
      winRate: winRate(won.count, lost.count),
      byStatus: statuses.map(({ status, count, value }) => ({
        status,
        count,
        value: value.toNumber(),
      })),
      byOwner: [...byOwner.entries()]
        .map(([ownerId, owner]) => ({
          ownerId,
          ownerName: ownerId
            ? (ownerNames.get(ownerId) ?? 'Unknown user')
            : 'Unassigned',
          count: owner.count,
          value: owner.value.toNumber(),
          wonCount: owner.won,
          lostCount: owner.lost,
          winRate: winRate(owner.won, owner.lost),
        }))
        .sort((a, b) => b.value - a.value || b.count - a.count),
    };
  }

  private async describeFilters(query: LeadReportQueryDto): Promise<string[]> {
    const timeZone = query.timeZone ?? 'UTC';
    const day = (value: string) =>
      new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date(value));
    const filters: string[] = [];
    if (query.status) filters.push(`Stage: ${query.status}`);
    if (query.ownerId) {
      const owner = await this.prisma.user.findUnique({
        where: { id: query.ownerId },
        select: { firstName: true, lastName: true },
      });
      filters.push(
        `Owner: ${owner ? `${owner.firstName} ${owner.lastName}` : 'Unknown'}`,
      );
    }
    if (query.createdFrom) filters.push(`Created from: ${day(query.createdFrom)}`);
    if (query.createdTo) filters.push(`Created to: ${day(query.createdTo)}`);
    return filters;
  }
}
