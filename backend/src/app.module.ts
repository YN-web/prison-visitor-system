
import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { VisitModule } from './visit/visit.module';
import { InmateModule } from './inmate/inmate.module';
import { PrisonModule } from './prison/prison.module';
import { UserModule } from './user/user.module';
import { ManagementModule } from './management/management.module';
import { NotificationsModule } from './notifications/notifications.module';
import { GateDutyModule } from './gate-duty/gate-duty.module';
import { ThrottlerModule } from '@nestjs/throttler';
import { VisitSlotsModule } from './visit-slots/visit-slots.module';

@Module({
  imports: [
    ThrottlerModule.forRoot([
      {
        ttl: 15 * 60 * 1000,
        limit: 5,
      },
    ]),
    PrismaModule,
    AuthModule,
    VisitModule,
    InmateModule,
    PrisonModule,
    UserModule,
    ManagementModule,
    NotificationsModule,
    GateDutyModule,
    VisitSlotsModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
