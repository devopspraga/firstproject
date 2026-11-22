import { IsString, MaxLength, MinLength } from 'class-validator';

export class CreateCustomerNoteDto {
  @IsString()
  @MinLength(1)
  @MaxLength(5000)
  body!: string;
}
