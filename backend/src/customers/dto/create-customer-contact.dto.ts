import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class CreateCustomerContactDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  type!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(254)
  value!: string;

  @IsOptional()
  @IsString()
  @MaxLength(80)
  label?: string;

  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;
}
