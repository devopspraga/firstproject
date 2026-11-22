import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser } from '../common/auth-user';
import { CurrentUser } from '../common/current-user.decorator';
import { JwtAuthGuard } from '../common/jwt-auth.guard';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import { CreateLeadDto } from './dto/create-lead.dto';
import { LeadQueryDto } from './dto/lead-query.dto';
import { UpdateLeadDto } from './dto/update-lead.dto';
import { LeadsService } from './leads.service';

@Controller('leads')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'MANAGER', 'EMPLOYEE')
@ApiBearerAuth()
@ApiTags('leads')
export class LeadsController {
  constructor(private readonly leadsService: LeadsService) {}

  @Get()
  list(@CurrentUser() actor: AuthUser, @Query() query: LeadQueryDto) {
    return this.leadsService.list(actor, query);
  }

  @Get(':id')
  getById(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) leadId: string) {
    return this.leadsService.getById(actor, leadId);
  }

  @Post()
  create(@CurrentUser() actor: AuthUser, @Body() dto: CreateLeadDto) {
    return this.leadsService.create(actor, dto);
  }

  @Patch(':id')
  update(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) leadId: string,
    @Body() dto: UpdateLeadDto,
  ) {
    return this.leadsService.update(actor, leadId, dto);
  }

  @Delete(':id')
  deactivate(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) leadId: string,
  ) {
    return this.leadsService.deactivate(actor, leadId);
  }
}
