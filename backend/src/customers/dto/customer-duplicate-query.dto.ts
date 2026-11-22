import { IsEmail, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class CustomerDuplicateQueryDto {
  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional()
  @IsUUID()
  excludeId?: string;
}
