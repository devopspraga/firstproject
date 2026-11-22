import { Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class CreateRecordingDto {
  @IsString()
  @MaxLength(1000)
  storageUri!: string;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(86400)
  durationSeconds!: number;

  @IsOptional()
  @IsDateString()
  retentionUntil?: string | null;
}
