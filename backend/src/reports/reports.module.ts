import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { LeadsModule } from '../leads/leads.module';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  imports: [AuthModule, LeadsModule],
  controllers: [ReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}
