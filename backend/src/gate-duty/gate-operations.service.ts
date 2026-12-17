
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { $Enums } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { GateDutyService } from './gate-duty.service';
import {
  fromZonedTime,
  formatInTimeZone,
} from 'date-fns-tz';

const TIME_ZONE = 'Africa/Kigali';

@Injectable()
export class GateOperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly gateDutyService: GateDutyService,
  ) {}

  // Checks whether staff can view visitor information.
  // Gate guards must also have an active gate duty.
  private async verifyViewingAccess(
    staffId: string,
    prisonId: string,
    allowedRoles: string[],
  ) {
    const staff = await this.prisma.user.findUnique({
      where: { id: staffId },
      include: { role: true },
    });

    if (!staff || !staff.isActive) {
      throw new ForbiddenException(
        'Your staff account is inactive or does not exist',
      );
    }

    if (!allowedRoles.includes(staff.role.name)) {
      throw new ForbiddenException(
        'You are not authorized to view visitor information',
      );
    }

    if (staff.prisonId !== prisonId) {
      throw new ForbiddenException(
        'You are not assigned to this prison',
      );
    }

    if (staff.role.name === 'GATE_GUARD') {
      await this.gateDutyService.verifyActiveGateDuty(
        staffId,
        prisonId,
      );
    }

    return staff;
  }

  // CHECK IN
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

    const todayString = formatInTimeZone(
      now,
      TIME_ZONE,
      'yyyy-MM-dd',
    );

    const tomorrowDate = new Date(
      `${todayString}T00:00:00.000Z`,
    );

    tomorrowDate.setUTCDate(
      tomorrowDate.getUTCDate() + 1,
    );

    const tomorrowString = tomorrowDate
      .toISOString()
      .slice(0, 10);

    const startOfToday = fromZonedTime(
      `${todayString}T00:00:00`,
      TIME_ZONE,
    );

    const startOfTomorrow = fromZonedTime(
      `${tomorrowString}T00:00:00`,
      TIME_ZONE,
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

  // CHECK OUT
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

  // SEARCH VISITOR BY VISITOR NUMBER
  async findVisitorByNumber(
    staffId: string,
    prisonId: string,
    visitorNumber: string,
  ) {
    await this.verifyViewingAccess(
      staffId,
      prisonId,
      [
        'GATE_GUARD',
        'PRISON_OFFICER',
        'SUPERINTENDENT',
      ],
    );

    const visitor = await this.prisma.visitorProfile.findUnique({
      where: { visitorNumber },
      select: {
        visitorNumber: true,
        user: {
          select: {
            id: true,
            fullName: true,
            phoneNumber: true,
            profilePhoto: true,
            isActive: true,
          },
        },
        visits: {
          where: {
            inmate: {
              prisonId,
            },
          },
          select: {
            id: true,
            visitDate: true,
            status: true,
            purpose: true,
            checkedInAt: true,
            checkedOutAt: true,
            inmate: {
              select: {
                fullName: true,
                inmateNumber: true,
              },
            },
          },
          orderBy: {
            visitDate: 'desc',
          },
          take: 20,
        },
      },
    });

    if (!visitor) {
      throw new NotFoundException('Visitor not found');
    }

    if (!visitor.user.isActive) {
      throw new BadRequestException(
        'This visitor account is inactive',
      );
    }

    return {
      message: 'Visitor found successfully',
      visitor: {
        visitorNumber: visitor.visitorNumber,
        fullName: visitor.user.fullName,
        phoneNumber: visitor.user.phoneNumber,
        profilePhoto: visitor.user.profilePhoto,
        visits: visitor.visits,
      },
    };
  }

  // TODAY'S EXPECTED VISITORS
  async getTodayExpectedVisitors(
    staffId: string,
    prisonId: string,
  ) {
    await this.verifyViewingAccess(
      staffId,
      prisonId,
      [
        'GATE_GUARD',
        'PRISON_OFFICER',
        'SUPERINTENDENT',
      ],
    );

    const now = new Date();

    const todayString = formatInTimeZone(
      now,
      TIME_ZONE,
      'yyyy-MM-dd',
    );

    const tomorrowDate = new Date(
      `${todayString}T00:00:00.000Z`,
    );

    tomorrowDate.setUTCDate(
      tomorrowDate.getUTCDate() + 1,
    );

    const tomorrowString = tomorrowDate
      .toISOString()
      .slice(0, 10);

    const startOfToday = fromZonedTime(
      `${todayString}T00:00:00`,
      TIME_ZONE,
    );

    const startOfTomorrow = fromZonedTime(
      `${tomorrowString}T00:00:00`,
      TIME_ZONE,
    );

    const visits = await this.prisma.visit.findMany({
      where: {
        visitDate: {
          gte: startOfToday,
          lt: startOfTomorrow,
        },
        status: {
          in: [
            $Enums.VisitStatus.APPROVED,
            $Enums.VisitStatus.CHECKED_IN,
            $Enums.VisitStatus.CHECKED_OUT,
          ],
        },
        inmate: {
          prisonId,
          isActive: true,
        },
      },
      select: {
        id: true,
        visitDate: true,
        status: true,
        purpose: true,
        checkedInAt: true,
        checkedOutAt: true,
        visitor: {
          select: {
            visitorNumber: true,
            user: {
              select: {
                fullName: true,
                phoneNumber: true,
                profilePhoto: true,
              },
            },
          },
        },
        inmate: {
          select: {
            inmateNumber: true,
            fullName: true,
          },
        },
      },
      orderBy: {
        visitDate: 'asc',
      },
    });

    return {
      message: 'Today expected visitors retrieved successfully',
      date: todayString,
      total: visits.length,
      visits,
    };
  }

  // TOMORROW'S EXPECTED VISITORS
  async getTomorrowExpectedVisitors(
    staffId: string,
    prisonId: string,
  ) {
    await this.verifyViewingAccess(
      staffId,
      prisonId,
      [
        'PRISON_OFFICER',
        'SUPERINTENDENT',
      ],
    );

    const now = new Date();

    const todayString = formatInTimeZone(
      now,
      TIME_ZONE,
      'yyyy-MM-dd',
    );

    const tomorrowDate = new Date(
      `${todayString}T00:00:00.000Z`,
    );

    tomorrowDate.setUTCDate(
      tomorrowDate.getUTCDate() + 1,
    );

    const tomorrowString = tomorrowDate
      .toISOString()
      .slice(0, 10);

    const dayAfterTomorrow = new Date(
      `${tomorrowString}T00:00:00.000Z`,
    );

    dayAfterTomorrow.setUTCDate(
      dayAfterTomorrow.getUTCDate() + 1,
    );

    const dayAfterTomorrowString = dayAfterTomorrow
      .toISOString()
      .slice(0, 10);

    const startOfTomorrow = fromZonedTime(
      `${tomorrowString}T00:00:00`,
      TIME_ZONE,
    );

    const startOfDayAfterTomorrow = fromZonedTime(
      `${dayAfterTomorrowString}T00:00:00`,
      TIME_ZONE,
    );

    const visits = await this.prisma.visit.findMany({
      where: {
        visitDate: {
          gte: startOfTomorrow,
          lt: startOfDayAfterTomorrow,
        },
        status: $Enums.VisitStatus.APPROVED,
        inmate: {
          prisonId,
          isActive: true,
        },
      },
      select: {
        id: true,
        visitDate: true,
        status: true,
        purpose: true,
        visitor: {
          select: {
            visitorNumber: true,
            user: {
              select: {
                fullName: true,
                phoneNumber: true,
                profilePhoto: true,
              },
            },
          },
        },
        inmate: {
          select: {
            inmateNumber: true,
            fullName: true,
          },
        },
      },
      orderBy: {
        visitDate: 'asc',
      },
    });

    return {
      message: 'Tomorrow expected visitors retrieved successfully',
      date: tomorrowString,
      total: visits.length,
      visits,
    };
  }


  
  // DAILY GATE ACTIVITY - SELECT ANY DATE
  async getDailyGateActivity(
    staffId: string,
    prisonId: string,
    selectedDate?: string,
  ) {
    await this.verifyViewingAccess(
      staffId,
      prisonId,
      [
        'GATE_GUARD',
        'PRISON_OFFICER',
        'SUPERINTENDENT',
      ],
    );

    // Use today's date if no date is provided.
    const dateString =
      selectedDate ||
      formatInTimeZone(
        new Date(),
        TIME_ZONE,
        'yyyy-MM-dd',
      );

    // Validate date format.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateString)) {
      throw new BadRequestException(
        'Invalid date format. Use YYYY-MM-DD',
      );
    }

    // Validate that the date actually exists.
    const parsedDate = new Date(
      `${dateString}T00:00:00.000Z`,
    );

    if (
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== dateString
    ) {
      throw new BadRequestException(
        'Invalid calendar date',
      );
    }

    // Calculate selected day's Kigali boundaries.
    const nextDate = new Date(parsedDate);
    nextDate.setUTCDate(nextDate.getUTCDate() + 1);

    const nextDateString = nextDate
      .toISOString()
      .slice(0, 10);

    const startOfDay = fromZonedTime(
      `${dateString}T00:00:00`,
      TIME_ZONE,
    );

    const startOfNextDay = fromZonedTime(
      `${nextDateString}T00:00:00`,
      TIME_ZONE,
    );

    // Get visitors who checked in or checked out
    // during the selected date.
    const visits = await this.prisma.visit.findMany({
      where: {
        inmate: {
          prisonId,
          isActive: true,
        },
        OR: [
          {
            checkedInAt: {
              gte: startOfDay,
              lt: startOfNextDay,
            },
          },
          {
            checkedOutAt: {
              gte: startOfDay,
              lt: startOfNextDay,
            },
          },
        ],
      },
      select: {
        id: true,
        status: true,
        visitDate: true,
        checkedInAt: true,
        checkedOutAt: true,
        visitor: {
          select: {
            visitorNumber: true,
            user: {
              select: {
                fullName: true,
                phoneNumber: true,
              },
            },
          },
        },
        inmate: {
          select: {
            inmateNumber: true,
            fullName: true,
          },
        },
      },
      orderBy: {
        checkedInAt: 'asc',
      },
    });

    // Current visitors inside the prison.
    const currentlyInside = await this.prisma.visit.count({
      where: {
        status: $Enums.VisitStatus.CHECKED_IN,
        checkedInAt: {
          not: null,
        },
        checkedOutAt: null,
        inmate: {
          prisonId,
          isActive: true,
        },
      },
    });

    const totalCheckedIn = visits.filter(
      (visit) =>
        visit.checkedInAt !== null &&
        visit.checkedInAt >= startOfDay &&
        visit.checkedInAt < startOfNextDay,
    ).length;

    const totalCheckedOut = visits.filter(
      (visit) =>
        visit.checkedOutAt !== null &&
        visit.checkedOutAt >= startOfDay &&
        visit.checkedOutAt < startOfNextDay,
    ).length;

    return {
      message: 'Daily gate activity retrieved successfully',
      date: dateString,
      summary: {
        totalCheckedIn,
        totalCheckedOut,
        currentlyInside,
      },
      totalRecords: visits.length,
      visits,
    };
  }


}
