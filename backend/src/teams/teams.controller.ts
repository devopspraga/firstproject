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
import { PaginationDto } from '../common/pagination.dto';
import { Roles } from '../common/roles.decorator';
import { RolesGuard } from '../common/roles.guard';
import { CreateTeamDto } from './dto/create-team.dto';
import { UpdateTeamDto } from './dto/update-team.dto';
import { TeamsService } from './teams.service';

@Controller('teams')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'MANAGER')
@ApiBearerAuth()
@ApiTags('teams')
export class TeamsController {
  constructor(private readonly teamsService: TeamsService) {}

  @Get()
  list(@CurrentUser() actor: AuthUser, @Query() query: PaginationDto) {
    return this.teamsService.list(actor, query);
  }

  @Get(':id')
  getById(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) teamId: string) {
    return this.teamsService.getById(actor, teamId);
  }

  @Post()
  @Roles('ADMIN')
  create(@Body() dto: CreateTeamDto) {
    return this.teamsService.create(dto);
  }

  @Patch(':id')
  @Roles('ADMIN')
  update(@Param('id', ParseUUIDPipe) teamId: string, @Body() dto: UpdateTeamDto) {
    return this.teamsService.update(teamId, dto);
  }

  @Delete(':id')
  @Roles('ADMIN')
  deactivate(@Param('id', ParseUUIDPipe) teamId: string) {
    return this.teamsService.deactivate(teamId);
  }
}
