import { LeadStatus } from '@prisma/client';
import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';

export interface LeadReportRow {
  id: string;
  title: string;
  status: LeadStatus;
  value: number | null;
  source: string | null;
  ownerName: string | null;
  customerName: string | null;
  company: string | null;
  expectedAt: Date | null;
  createdAt: Date;
}

export interface LeadReportSummary {
  totalLeads: number;
  totalValue: number;
  openValue: number;
  wonValue: number;
  /** Won leads as a share of closed (won + lost) leads; null when none are closed. */
  winRate: number | null;
  byStatus: { status: LeadStatus; count: number; value: number }[];
  byOwner: {
    ownerId: string | null;
    ownerName: string;
    count: number;
    value: number;
    wonCount: number;
    lostCount: number;
    winRate: number | null;
  }[];
}

export interface LeadReportData {
  summary: LeadReportSummary;
  rows: LeadReportRow[];
  generatedAt: Date;
  generatedBy: string;
  scopeLabel: string;
  filters: string[];
  timeZone: string;
}

const stageLabels: Record<LeadStatus, string> = {
  NEW: 'New',
  CONTACTED: 'Contacted',
  QUALIFIED: 'Qualified',
  PROPOSAL: 'Proposal',
  WON: 'Won',
  LOST: 'Lost',
};

const moneyFormat = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatPercent(rate: number | null): string {
  return rate === null ? '-' : `${(rate * 100).toFixed(1)}%`;
}

function formatDay(value: Date | null, timeZone: string): string {
  return value ? new Intl.DateTimeFormat('en-CA', { timeZone }).format(value) : '';
}

function formatGeneratedAt(report: LeadReportData): string {
  const stamp = new Intl.DateTimeFormat('en-CA', {
    timeZone: report.timeZone,
    dateStyle: 'short',
    timeStyle: 'short',
    hourCycle: 'h23',
  }).format(report.generatedAt);
  return `${stamp} (${report.timeZone})`;
}

function filterSummary(report: LeadReportData): string {
  return report.filters.length ? report.filters.join(' | ') : 'None';
}

interface PdfColumn {
  header: string;
  width: number;
  align?: 'left' | 'right';
}

const PDF_FONT = 'Helvetica';
const PDF_BOLD_FONT = 'Helvetica-Bold';
const PDF_INK = '#263f58';
const PDF_MUTED = '#687d91';
const PDF_RULE = '#dfe6ee';
const PDF_HEADER_FILL = '#f1f5f9';
const PDF_CELL_PADDING = 4;
const PDF_TEXT_SIZE = 8;

function pdfRowHeight(
  doc: PDFKit.PDFDocument,
  columns: PdfColumn[],
  cells: string[],
  font: string,
): number {
  doc.font(font).fontSize(PDF_TEXT_SIZE);
  const heights = cells.map((cell, index) =>
    doc.heightOfString(cell || ' ', {
      width: columns[index].width - PDF_CELL_PADDING * 2,
    }),
  );
  return Math.max(...heights) + PDF_CELL_PADDING * 2;
}

function drawPdfRow(
  doc: PDFKit.PDFDocument,
  columns: PdfColumn[],
  cells: string[],
  font: string,
  fill?: string,
): void {
  const height = pdfRowHeight(doc, columns, cells, font);
  const left = doc.page.margins.left;
  const top = doc.y;
  const width = columns.reduce((sum, column) => sum + column.width, 0);
  if (fill) doc.rect(left, top, width, height).fill(fill);
  let x = left;
  columns.forEach((column, index) => {
    doc
      .fillColor(PDF_INK)
      .text(cells[index], x + PDF_CELL_PADDING, top + PDF_CELL_PADDING, {
        width: column.width - PDF_CELL_PADDING * 2,
        align: column.align ?? 'left',
      });
    x += column.width;
  });
  doc
    .moveTo(left, top + height)
    .lineTo(left + width, top + height)
    .strokeColor(PDF_RULE)
    .lineWidth(0.5)
    .stroke();
  doc.x = left;
  doc.y = top + height;
}

function drawPdfTable(
  doc: PDFKit.PDFDocument,
  columns: PdfColumn[],
  rows: string[][],
): void {
  const headers = columns.map((column) => column.header);
  const pageBottom = () => doc.page.height - doc.page.margins.bottom;
  const headerHeight = pdfRowHeight(doc, columns, headers, PDF_BOLD_FONT);
  rows.forEach((row, index) => {
    const height = pdfRowHeight(doc, columns, row, PDF_FONT);
    if (index === 0) {
      // Keep the header attached to the first row.
      if (doc.y + headerHeight + height > pageBottom()) doc.addPage();
      drawPdfRow(doc, columns, headers, PDF_BOLD_FONT, PDF_HEADER_FILL);
    } else if (doc.y + height > pageBottom()) {
      doc.addPage();
      drawPdfRow(doc, columns, headers, PDF_BOLD_FONT, PDF_HEADER_FILL);
    }
    drawPdfRow(doc, columns, row, PDF_FONT);
  });
}

function drawPdfHeading(doc: PDFKit.PDFDocument, text: string): void {
  // Leaves room for the heading, a table header, and a row before breaking.
  if (doc.y + 70 > doc.page.height - doc.page.margins.bottom) doc.addPage();
  doc.moveDown(1);
  doc.x = doc.page.margins.left;
  doc.font(PDF_BOLD_FONT).fontSize(11).fillColor(PDF_INK).text(text);
  doc.moveDown(0.4);
}

export function renderLeadReportPdf(report: LeadReportData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margin: 36,
      bufferPages: true,
      info: { Title: 'Lead report', Creator: 'ConnectCRM' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const { summary } = report;
    doc.font(PDF_BOLD_FONT).fontSize(18).fillColor(PDF_INK).text('Lead report');
    doc.moveDown(0.3);
    doc.font(PDF_FONT).fontSize(9).fillColor(PDF_MUTED);
    doc.text(`Generated ${formatGeneratedAt(report)} by ${report.generatedBy}`);
    doc.text(`Scope: ${report.scopeLabel}`);
    doc.text(`Filters: ${filterSummary(report)}`);

    drawPdfHeading(doc, 'Summary');
    drawPdfTable(
      doc,
      [
        { header: 'Total leads', width: 120, align: 'right' },
        { header: 'Total value (INR)', width: 160, align: 'right' },
        { header: 'Open value (INR)', width: 160, align: 'right' },
        { header: 'Won value (INR)', width: 160, align: 'right' },
        { header: 'Win rate (won / closed)', width: 169, align: 'right' },
      ],
      [
        [
          summary.totalLeads.toLocaleString('en-IN'),
          moneyFormat.format(summary.totalValue),
          moneyFormat.format(summary.openValue),
          moneyFormat.format(summary.wonValue),
          formatPercent(summary.winRate),
        ],
      ],
    );

    drawPdfHeading(doc, 'By pipeline stage');
    drawPdfTable(
      doc,
      [
        { header: 'Stage', width: 360 },
        { header: 'Leads', width: 160, align: 'right' },
        { header: 'Value (INR)', width: 249, align: 'right' },
      ],
      summary.byStatus.map(({ status, count, value }) => [
        stageLabels[status],
        count.toLocaleString('en-IN'),
        moneyFormat.format(value),
      ]),
    );

    if (summary.byOwner.length) {
      drawPdfHeading(doc, 'By owner');
      drawPdfTable(
        doc,
        [
          { header: 'Owner', width: 279 },
          { header: 'Leads', width: 90, align: 'right' },
          { header: 'Value (INR)', width: 160, align: 'right' },
          { header: 'Won', width: 70, align: 'right' },
          { header: 'Lost', width: 70, align: 'right' },
          { header: 'Win rate', width: 100, align: 'right' },
        ],
        summary.byOwner.map((owner) => [
          owner.ownerName,
          owner.count.toLocaleString('en-IN'),
          moneyFormat.format(owner.value),
          owner.wonCount.toLocaleString('en-IN'),
          owner.lostCount.toLocaleString('en-IN'),
          formatPercent(owner.winRate),
        ]),
      );
    }

    if (report.rows.length) {
      doc.addPage();
      doc.font(PDF_BOLD_FONT).fontSize(11).fillColor(PDF_INK).text('Lead details');
      doc.moveDown(0.4);
      drawPdfTable(
        doc,
        [
          { header: 'Lead', width: 185 },
          { header: 'Stage', width: 55 },
          { header: 'Value (INR)', width: 75, align: 'right' },
          { header: 'Source', width: 75 },
          { header: 'Owner', width: 95 },
          { header: 'Customer', width: 134 },
          { header: 'Expected close', width: 75 },
          { header: 'Created', width: 75 },
        ],
        report.rows.map((row) => [
          row.title,
          stageLabels[row.status],
          row.value === null ? '' : moneyFormat.format(row.value),
          row.source ?? '',
          row.ownerName ?? 'Unassigned',
          [row.customerName, row.company].filter(Boolean).join(' - '),
          formatDay(row.expectedAt, report.timeZone),
          formatDay(row.createdAt, report.timeZone),
        ]),
      );
    }

    const { start, count } = doc.bufferedPageRange();
    for (let index = start; index < start + count; index += 1) {
      doc.switchToPage(index);
      // Footer text sits inside the bottom margin; without this PDFKit would add a page.
      const { bottom, left } = doc.page.margins;
      doc.page.margins.bottom = 0;
      doc
        .font(PDF_FONT)
        .fontSize(PDF_TEXT_SIZE)
        .fillColor(PDF_MUTED)
        .text(`Page ${index + 1} of ${count}`, left, doc.page.height - 24, {
          width: doc.page.width - left * 2,
          align: 'right',
          lineBreak: false,
        });
      doc.page.margins.bottom = bottom;
    }
    doc.end();
  });
}

const XLSX_MONEY = '#,##0.00';
const XLSX_DATE = 'yyyy-mm-dd';
const XLSX_PERCENT = '0.0%';

/** Excel dates have no time zone, so store the viewer's calendar day as a UTC date. */
function excelDay(value: Date | null, timeZone: string): Date | null {
  return value ? new Date(`${formatDay(value, timeZone)}T00:00:00Z`) : null;
}

function styleHeader(row: ExcelJS.Row): void {
  row.font = { bold: true, color: { argb: 'FF263F58' } };
  row.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF1F5F9' },
    };
  });
}

export async function renderLeadReportXlsx(report: LeadReportData): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ConnectCRM';
  workbook.created = report.generatedAt;
  const { summary } = report;

  const overview = workbook.addWorksheet('Summary');
  overview.columns = [
    { width: 30 },
    { width: 18 },
    { width: 18 },
    { width: 10 },
    { width: 10 },
    { width: 12 },
  ];
  overview.addRow(['Lead report']).font = { bold: true, size: 16 };
  overview.addRow(['Generated', formatGeneratedAt(report)]);
  overview.addRow(['Generated by', report.generatedBy]);
  overview.addRow(['Scope', report.scopeLabel]);
  overview.addRow(['Filters', filterSummary(report)]);
  overview.addRow([]);
  styleHeader(overview.addRow(['Metric', 'Value']));
  overview.addRow(['Total leads', summary.totalLeads]);
  overview.addRow(['Total value (INR)', summary.totalValue]).getCell(2).numFmt =
    XLSX_MONEY;
  overview.addRow(['Open value (INR)', summary.openValue]).getCell(2).numFmt =
    XLSX_MONEY;
  overview.addRow(['Won value (INR)', summary.wonValue]).getCell(2).numFmt = XLSX_MONEY;
  overview.addRow(['Win rate (won / closed)', summary.winRate]).getCell(2).numFmt =
    XLSX_PERCENT;
  overview.addRow([]);
  styleHeader(overview.addRow(['Stage', 'Leads', 'Value (INR)']));
  for (const { status, count, value } of summary.byStatus) {
    overview.addRow([stageLabels[status], count, value]).getCell(3).numFmt = XLSX_MONEY;
  }
  overview.addRow([]);
  styleHeader(
    overview.addRow(['Owner', 'Leads', 'Value (INR)', 'Won', 'Lost', 'Win rate']),
  );
  for (const owner of summary.byOwner) {
    const row = overview.addRow([
      owner.ownerName,
      owner.count,
      owner.value,
      owner.wonCount,
      owner.lostCount,
      owner.winRate,
    ]);
    row.getCell(3).numFmt = XLSX_MONEY;
    row.getCell(6).numFmt = XLSX_PERCENT;
  }

  const details = workbook.addWorksheet('Leads', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  details.columns = [
    { header: 'Lead', key: 'title', width: 42 },
    { header: 'Stage', key: 'status', width: 12 },
    { header: 'Value (INR)', key: 'value', width: 16, style: { numFmt: XLSX_MONEY } },
    { header: 'Source', key: 'source', width: 18 },
    { header: 'Owner', key: 'owner', width: 24 },
    { header: 'Customer', key: 'customer', width: 24 },
    { header: 'Company', key: 'company', width: 26 },
    {
      header: 'Expected close',
      key: 'expectedAt',
      width: 15,
      style: { numFmt: XLSX_DATE },
    },
    { header: 'Created', key: 'createdAt', width: 13, style: { numFmt: XLSX_DATE } },
  ];
  styleHeader(details.getRow(1));
  details.autoFilter = { from: 'A1', to: 'I1' };
  for (const row of report.rows) {
    details.addRow({
      title: row.title,
      status: stageLabels[row.status],
      value: row.value,
      source: row.source,
      owner: row.ownerName ?? 'Unassigned',
      customer: row.customerName,
      company: row.company,
      expectedAt: excelDay(row.expectedAt, report.timeZone),
      createdAt: excelDay(row.createdAt, report.timeZone),
    });
  }

  return Buffer.from(await workbook.xlsx.writeBuffer());
}
