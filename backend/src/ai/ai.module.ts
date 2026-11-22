import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { CallsModule } from '../calls/calls.module';
import { CustomersModule } from '../customers/customers.module';
import { LeadsModule } from '../leads/leads.module';
import { TasksModule } from '../tasks/tasks.module';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';
import { ChatTools } from './chat.tools';

@Module({
  imports: [AuthModule, CustomersModule, LeadsModule, TasksModule, CallsModule],
  controllers: [AiController, ChatController],
  providers: [AiService, ChatService, ChatTools],
  exports: [AiService],
})
export class AiModule {}
