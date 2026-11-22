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
import { CreateTaskDto } from './dto/create-task.dto';
import { TaskQueryDto } from './dto/task-query.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { TasksService } from './tasks.service';

@Controller('tasks')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'MANAGER', 'EMPLOYEE')
@ApiBearerAuth()
@ApiTags('tasks')
export class TasksController {
  constructor(private readonly tasksService: TasksService) {}

  @Get()
  list(@CurrentUser() actor: AuthUser, @Query() query: TaskQueryDto) {
    return this.tasksService.list(actor, query);
  }

  @Get(':id')
  getById(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) taskId: string) {
    return this.tasksService.getById(actor, taskId);
  }

  @Post()
  create(@CurrentUser() actor: AuthUser, @Body() dto: CreateTaskDto) {
    return this.tasksService.create(actor, dto);
  }

  @Patch(':id')
  update(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) taskId: string,
    @Body() dto: UpdateTaskDto,
  ) {
    return this.tasksService.update(actor, taskId, dto);
  }

  @Delete(':id')
  deactivate(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) taskId: string,
  ) {
    return this.tasksService.deactivate(actor, taskId);
  }
}
