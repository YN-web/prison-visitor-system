import {
  Controller,
  Get,
  Patch,
  Param,
  Request,
  UseGuards,
} from '@nestjs/common';

import { NotificationsService } from './notifications.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';

@Controller('notifications')
@UseGuards(JwtAuthGuard, RolesGuard)
export class NotificationsController {
  constructor(
    private readonly notificationsService: NotificationsService,
  ) {}

  // =========================
  // STAFF NOTIFICATIONS
  // =========================

  @Get('staff')
  @Roles(
    'ADMIN',
    'PRISON_OFFICER',
    'GATE_GUARD',
    'SUPERINTENDENT',
    'IT_SUPPORT',
  )
  findStaffNotifications(@Request() request: any) {
    return this.notificationsService.findAll(request.user.userId);
  }

  @Get('staff/unread-count')
  @Roles(
    'ADMIN',
    'PRISON_OFFICER',
    'GATE_GUARD',
    'SUPERINTENDENT',
    'IT_SUPPORT',
  )
  countStaffUnread(@Request() request: any) {
    return this.notificationsService.countUnread(request.user.userId);
  }

  @Patch('staff/:id/read')
  @Roles(
    'ADMIN',
    'PRISON_OFFICER',
    'GATE_GUARD',
    'SUPERINTENDENT',
    'IT_SUPPORT',
  )
  markStaffAsRead(
    @Request() request: any,
    @Param('id') notificationId: string,
  ) {
    return this.notificationsService.markAsRead(
      request.user.userId,
      notificationId,
    );
  }

  @Patch('staff/read-all')
  @Roles(
    'ADMIN',
    'PRISON_OFFICER',
    'GATE_GUARD',
    'SUPERINTENDENT',
    'IT_SUPPORT',
  )
  markAllStaffAsRead(@Request() request: any) {
    return this.notificationsService.markAllAsRead(
      request.user.userId,
    );
  }

  // =========================
  // VISITOR NOTIFICATIONS
  // =========================

  @Get('visitor')
  @Roles('VISITOR')
  findVisitorNotifications(@Request() request: any) {
    return this.notificationsService.findAll(request.user.userId);
  }

  @Get('visitor/unread-count')
  @Roles('VISITOR')
  countVisitorUnread(@Request() request: any) {
    return this.notificationsService.countUnread(request.user.userId);
  }

  @Patch('visitor/:id/read')
  @Roles('VISITOR')
  markVisitorAsRead(
    @Request() request: any,
    @Param('id') notificationId: string,
  ) {
    return this.notificationsService.markAsRead(
      request.user.userId,
      notificationId,
    );
  }

  @Patch('visitor/read-all')
  @Roles('VISITOR')
  markAllVisitorAsRead(@Request() request: any) {
    return this.notificationsService.markAllAsRead(
      request.user.userId,
    );
  }
}