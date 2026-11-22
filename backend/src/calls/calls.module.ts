import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CustomersModule } from '../customers/customers.module';
import { CallsController } from './calls.controller';
import { CallsService } from './calls.service';
import { MockTelephonyProvider, TELEPHONY_PROVIDER } from './telephony-provider';

@Module({
  imports: [AuthModule, CustomersModule],
  controllers: [CallsController],
  providers: [
    CallsService,
    MockTelephonyProvider,
    { provide: TELEPHONY_PROVIDER, useExisting: MockTelephonyProvider },
  ],
  exports: [CallsService],
})
export class CallsModule {}
