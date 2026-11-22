import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

export const CHAT_HISTORY_LIMIT = 20;
export const CHAT_MESSAGE_MAX_CHARS = 4000;

export class ChatMessageDto {
  @ApiProperty({ enum: ['user', 'assistant'] })
  @IsIn(['user', 'assistant'])
  role!: 'user' | 'assistant';

  @ApiProperty({ maxLength: CHAT_MESSAGE_MAX_CHARS })
  @IsString()
  @MinLength(1)
  @MaxLength(CHAT_MESSAGE_MAX_CHARS)
  content!: string;
}

export class ChatDto {
  @ApiProperty({ type: [ChatMessageDto], maxItems: CHAT_HISTORY_LIMIT })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(CHAT_HISTORY_LIMIT)
  @ValidateNested({ each: true })
  @Type(() => ChatMessageDto)
  messages!: ChatMessageDto[];
}
