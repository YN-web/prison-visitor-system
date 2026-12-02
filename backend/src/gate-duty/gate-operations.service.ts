
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { $Enums } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { GateDutyService } from './gate-duty.service';

@Injectable()
export class GateOperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateDutyService: GateDutyService,
  ) {}

  async checkIn(
    staffId: string,
    prisonId: string,
    visitId: string,
  ) {
    await this.gateDutyService.verifyActiveGateDuty(
      staffId,
      prisonId,
    );

    const visit = await this.prisma.visit.findUnique({
      where: { id: visitId },
      include: {
        inmate: true,
        slot: true,
      },
    });

    if (!visit) {
      throw new NotFoundException('Visit not found');
    }

    if (visit.inmate.prisonId !== prisonId) {
      throw new ForbiddenException(
        'This visit belongs to another prison',
      );
    }

    if (visit.slot && visit.slot.prisonId !== prisonId) {
      throw new ForbiddenException(
        'The visit slot belongs to another prison',
      );
    }

    if (!visit.inmate.isActive) {
      throw new BadRequestException(
        'The inmate is not active',
      );
    }

    if (visit.status !== $Enums.VisitStatus.APPROVED) {
      throw new BadRequestException(
        'Only approved visits can check in',
      );
    }

    const now = new Date();

    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);

    const startOfTomorrow = new Date(startOfToday);
    startOfTomorrow.setDate(
      startOfTomorrow.getDate() + 1,
    );

    if (
      visit.visitDate < startOfToday ||
      visit.visitDate >= startOfTomorrow
    ) {
      throw new BadRequestException(
        'Only visits scheduled for today can check in',
      );
    }

    // Allow check-in from 30 minutes before
    // until 60 minutes after the scheduled visit time.
    const earliestCheckIn = new Date(
      visit.visitDate.getTime() - 30 * 60 * 1000,
    );

    const latestCheckIn = new Date(
      visit.visitDate.getTime() + 60 * 60 * 1000,
    );

    if (now < earliestCheckIn || now > latestCheckIn) {
      throw new BadRequestException(
        'Check-in is only allowed from 30 minutes before until 60 minutes after the scheduled visit time',
      );
    }

    if (visit.checkedInAt || visit.checkedOutAt) {
      throw new BadRequestException(
        'This visit has already been checked in or completed',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      const result = await tx.visit.updateMany({
        where: {
          id: visitId,
          status: $Enums.VisitStatus.APPROVED,
          checkedInAt: null,
          checkedOutAt: null,
        },
        data: {
          status: $Enums.VisitStatus.CHECKED_IN,
          checkedInAt: now,
        },
      });

      if (result.count !== 1) {
        throw new BadRequestException(
          'This visit has already been processed. Refresh and try again.',
        );
      }

      await tx.auditLog.create({
        data: {
          userId: staffId,
          action: 'VISITOR_CHECK_IN',
          entity: 'Visit',
          entityId: visitId,
          details: JSON.stringify({
            prisonId,
            visitorId: visit.visitorId,
            inmateId: visit.inmateId,
            checkedInAt: now.toISOString(),
          }),
        },
      });
    });

    return {
      message: 'Visitor checked in successfully',
      visitId,
      checkedInAt: now,
      checkedInBy: staffId,
      status: $Enums.VisitStatus.CHECKED_IN,
    };
  }

  async checkOut(
    staffId: string,
    prisonId: string,
    visitId: string,
  ) {
    await this.gateDutyService.verifyActiveGateDuty(
      staffId,
      prisonId,
    );

    const visit = await this.prisma.visit.findUnique({
      where: { id: visitId },
      include: {
        inmate: true,
      },
    });

    if (!visit) {
      throw new NotFoundException('Visit not found');
    }

    if (visit.inmate.prisonId !== prisonId) {
      throw new ForbiddenException(
        'This visit does not belong to your assigned prison',
      );
    }

    if (visit.status !== $Enums.VisitStatus.CHECKED_IN) {
      throw new BadRequestException(
        'Only checked-in visitors can be checked out',
      );
    }

    if (!visit.checkedInAt || visit.checkedOutAt) {
      throw new BadRequestException(
        'This visit cannot be checked out',
      );
    }

    const checkedOutAt = new Date();

    await this.prisma.$transaction(async (tx) => {
      const result = await tx.visit.updateMany({
        where: {
          id: visitId,
          status: $Enums.VisitStatus.CHECKED_IN,
          checkedInAt: { not: null },
          checkedOutAt: null,
        },
        data: {
          status: $Enums.VisitStatus.CHECKED_OUT,
          checkedOutAt,
        },
      });

      if (result.count !== 1) {
        throw new BadRequestException(
          'Check-out failed. The visit may already be checked out',
        );
      }

      await tx.auditLog.create({
        data: {
          userId: staffId,
          action: 'VISITOR_CHECK_OUT',
          entity: 'Visit',
          entityId: visitId,
          details: JSON.stringify({
            prisonId,
            visitorId: visit.visitorId,
            inmateId: visit.inmateId,
            checkedOutAt: checkedOutAt.toISOString(),
          }),
        },
      });
    });

    return {
      message: 'Visitor checked out successfully',
      visitId,
      checkedOutAt,
      checkedOutBy: staffId,
      status: $Enums.VisitStatus.CHECKED_OUT,
    };
  }
}
