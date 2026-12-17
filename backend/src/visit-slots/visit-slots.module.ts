import { Module } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { VisitSlotsController } from './visit-slots.controller';
import { VisitSlotsService } from './visit-slots.service';
import { PrismaModule } from '../prisma/prisma.module';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [
    PrismaModule,
    PassportModule.register({
      defaultStrategy: 'jwt',
    }),
    AuthModule,
  ],
  controllers: [VisitSlotsController],
  providers: [VisitSlotsService],
})
export class VisitSlotsModule {}