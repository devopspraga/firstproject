import { CallDirection, CallStatus } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateCallDto {
  @IsEnum(CallDirection)
  direction!: CallDirection;

  @IsOptional()
  @IsIn([CallStatus.COMPLETED, CallStatus.MISSED, CallStatus.ABANDONED])
  status?: CallStatus;

  @IsOptional()
  @IsDateString()
  startedAt?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(86400)
  durationSeconds?: number;

  @IsOptional()
  @IsUUID()
  customerId?: string | null;

  @IsOptional()
  @IsUUID()
  dispositionId?: string | null;

  @IsOptional()
  @IsBoolean()
  recordingConsent?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  notes?: string;
}
