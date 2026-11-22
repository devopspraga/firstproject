import { IsBoolean, IsOptional, IsUUID } from 'class-validator';

export class DialCallDto {
  @IsUUID()
  customerId!: string;

  @IsOptional()
  @IsBoolean()
  recordingConsent?: boolean;
}
