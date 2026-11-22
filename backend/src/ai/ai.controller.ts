import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import { AiService } from './ai.service';
import { CompleteDto } from './dto/complete.dto';

@Controller('ai')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'MANAGER', 'EMPLOYEE')
@ApiBearerAuth()
@ApiTags('ai')
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Post('complete')
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  async complete(@Body() dto: CompleteDto) {
    const text = await this.aiService.complete(dto.prompt, { effort: dto.effort });
    return { text };
  }
}
