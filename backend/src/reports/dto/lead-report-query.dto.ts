import { LeadStatus } from '@prisma/client';
import { IsEnum, IsISO8601, IsOptional, IsTimeZone, IsUUID } from 'class-validator';

export class LeadReportQueryDto {
  @IsOptional()
  @IsEnum(LeadStatus)
  status?: LeadStatus;

  @IsOptional()
  @IsUUID()
  ownerId?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  createdFrom?: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  createdTo?: string;

  @IsOptional()
  @IsTimeZone()
  timeZone?: string;
}
