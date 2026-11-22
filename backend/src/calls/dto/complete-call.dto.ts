import { CallStatus } from '@prisma/client';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CompleteCallDto {
  @IsOptional()
  @IsIn([CallStatus.COMPLETED, CallStatus.MISSED, CallStatus.ABANDONED])
  status?: CallStatus;

  @IsOptional()
  @IsUUID()
  dispositionId?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  notes?: string;
}
