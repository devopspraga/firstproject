import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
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
import { CallQueryDto } from './dto/call-query.dto';
import { CompleteCallDto } from './dto/complete-call.dto';
import { CreateCallDto } from './dto/create-call.dto';
import { CreateCallNoteDto } from './dto/create-call-note.dto';
import { CreateRecordingDto } from './dto/create-recording.dto';
import { DialCallDto } from './dto/dial-call.dto';
import { CallsService } from './calls.service';

@Controller('calls')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'MANAGER', 'EMPLOYEE')
@ApiBearerAuth()
@ApiTags('calls')
export class CallsController {
  constructor(private readonly callsService: CallsService) {}

  @Get()
  list(@CurrentUser() actor: AuthUser, @Query() query: CallQueryDto) {
    return this.callsService.list(actor, query);
  }

  @Get('dispositions')
  listDispositions() {
    return this.callsService.listDispositions();
  }

  @Post()
  create(@CurrentUser() actor: AuthUser, @Body() dto: CreateCallDto) {
    return this.callsService.create(actor, dto);
  }

  @Post('dial')
  dial(@CurrentUser() actor: AuthUser, @Body() dto: DialCallDto) {
    return this.callsService.dial(actor, dto);
  }

  @Get(':id')
  getById(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) callId: string) {
    return this.callsService.getById(actor, callId);
  }

  @Post(':id/complete')
  complete(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) callId: string,
    @Body() dto: CompleteCallDto,
  ) {
    return this.callsService.complete(actor, callId, dto);
  }

  @Post(':id/notes')
  addNote(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) callId: string,
    @Body() dto: CreateCallNoteDto,
  ) {
    return this.callsService.addNote(actor, callId, dto);
  }

  @Post(':id/recording')
  @Roles('ADMIN', 'MANAGER')
  addRecording(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) callId: string,
    @Body() dto: CreateRecordingDto,
  ) {
    return this.callsService.addRecording(actor, callId, dto);
  }

  @Get(':id/recording')
  getRecordingPlayback(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) callId: string,
  ) {
    return this.callsService.getRecordingPlayback(actor, callId);
  }
}
