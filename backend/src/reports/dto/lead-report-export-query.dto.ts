import { IsIn } from 'class-validator';
import { LeadReportQueryDto } from './lead-report-query.dto';

export const leadReportFormats = ['pdf', 'xlsx'] as const;
export type LeadReportFormat = (typeof leadReportFormats)[number];

export class LeadReportExportQueryDto extends LeadReportQueryDto {
  @IsIn(leadReportFormats)
  format!: LeadReportFormat;
}
