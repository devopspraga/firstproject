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
import { CreateCustomerContactDto } from './dto/create-customer-contact.dto';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { CreateCustomerNoteDto } from './dto/create-customer-note.dto';
import { CustomerDuplicateQueryDto } from './dto/customer-duplicate-query.dto';
import { CustomerQueryDto } from './dto/customer-query.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';
import { CustomersService } from './customers.service';

@Controller('customers')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN', 'MANAGER', 'EMPLOYEE')
@ApiBearerAuth()
@ApiTags('customers')
export class CustomersController {
  constructor(private readonly customersService: CustomersService) {}

  @Get()
  list(@CurrentUser() actor: AuthUser, @Query() query: CustomerQueryDto) {
    return this.customersService.list(actor, query);
  }

  @Get('duplicates')
  findDuplicates(
    @CurrentUser() actor: AuthUser,
    @Query() query: CustomerDuplicateQueryDto,
  ) {
    return this.customersService.findDuplicates(actor, query);
  }

  @Get(':id')
  getById(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) customerId: string,
  ) {
    return this.customersService.getById(actor, customerId);
  }

  @Post()
  create(@CurrentUser() actor: AuthUser, @Body() dto: CreateCustomerDto) {
    return this.customersService.create(actor, dto);
  }

  @Patch(':id')
  update(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) customerId: string,
    @Body() dto: UpdateCustomerDto,
  ) {
    return this.customersService.update(actor, customerId, dto);
  }

  @Delete(':id')
  deactivate(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) customerId: string,
  ) {
    return this.customersService.deactivate(actor, customerId);
  }

  @Post(':id/notes')
  addNote(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) customerId: string,
    @Body() dto: CreateCustomerNoteDto,
  ) {
    return this.customersService.addNote(actor, customerId, dto);
  }

  @Post(':id/contacts')
  addContact(
    @CurrentUser() actor: AuthUser,
    @Param('id', ParseUUIDPipe) customerId: string,
    @Body() dto: CreateCustomerContactDto,
  ) {
    return this.customersService.addContact(actor, customerId, dto);
  }
}
