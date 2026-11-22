import { Controller, Get, Query, StreamableFile, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AuthUser } from '../common/auth-user';
import { CurrentUser } from '../common/current-user.decorator';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import { LeadReportExportQueryDto } from './dto/lead-report-export-query.dto';
import { LeadReportQueryDto } from './dto/lead-report-query.dto';
import { ReportsService } from './reports.service';

@Controller('reports')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'MANAGER')
@ApiBearerAuth()
@ApiTags('reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('leads')
  leadReport(@CurrentUser() actor: AuthUser, @Query() query: LeadReportQueryDto) {
    return this.reportsService.getLeadReport(actor, query);
  }

  @Get('leads/export')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  async exportLeadReport(
    @CurrentUser() actor: AuthUser,
    @Query() query: LeadReportExportQueryDto,
  ): Promise<StreamableFile> {
    const file = await this.reportsService.exportLeadReport(actor, query);
    return new StreamableFile(file.content, {
      type: file.contentType,
      disposition: `attachment; filename="${file.fileName}"`,
      length: file.content.length,
    });
  }
}
