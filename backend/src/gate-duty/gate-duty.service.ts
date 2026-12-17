
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, $Enums } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  fromZonedTime,
  formatInTimeZone,
} from 'date-fns-tz';

const TIME_ZONE = 'Africa/Kigali';

const SHIFT_SCHEDULE = {
  MORNING: {
    start: '06:00',
    end: '14:00',
    startMinutes: 360,
    endMinutes: 840,
  },
  AFTERNOON: {
    start: '14:00',
    end: '22:00',
    startMinutes: 840,
    endMinutes: 1320,
  },
  NIGHT: {
    start: '22:00',
    end: '06:00',
    startMinutes: 1320,
    endMinutes: 360,
  },
};

@Injectable()
export class GateDutyService {
  constructor(private readonly prisma: PrismaService) {}

  async createAssignment(data: {
    staffId: string;
    prisonId: string;
    dutyDate: string;
    shift: $Enums.GateShift;
    assignedById: string;
  }) {
    const dateOnly = data.dutyDate.slice(0, 10);

    const parsedDate = new Date(
      `${dateOnly}T00:00:00.000Z`,
    );

    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(dateOnly) ||
      Number.isNaN(parsedDate.getTime()) ||
      parsedDate.toISOString().slice(0, 10) !== dateOnly
    ) {
      throw new BadRequestException('Invalid duty date');
    }

    const dutyDate = fromZonedTime(
      `${dateOnly}T00:00:00`,
      TIME_ZONE,
    );

    const todayString = formatInTimeZone(
      new Date(),
      TIME_ZONE,
      'yyyy-MM-dd',
    );

    const todayStart = fromZonedTime(
      `${todayString}T00:00:00`,
      TIME_ZONE,
    );

    if (dutyDate < todayStart) {
      throw new BadRequestException(
        'Duty date cannot be in the past',
      );
    }

    const tomorrowDate = new Date(
      `${dateOnly}T00:00:00.000Z`,
    );
    tomorrowDate.setUTCDate(
      tomorrowDate.getUTCDate() + 1,
    );

    const nextDayString = tomorrowDate
      .toISOString()
      .slice(0, 10);

    const nextDayStart = fromZonedTime(
      `${nextDayString}T00:00:00`,
      TIME_ZONE,
    );

    const staff = await this.prisma.user.findUnique({
      where: { id: data.staffId },
      include: { role: true },
    });

    if (!staff || !staff.isActive) {
      throw new NotFoundException(
        'Active staff member not found',
      );
    }

    if (staff.role.name !== 'GATE_GUARD') {
      throw new BadRequestException(
        'Only gate guards can be assigned to gate duty',
      );
    }

    if (staff.prisonId !== data.prisonId) {
      throw new BadRequestException(
        'Staff member must belong to the selected prison',
      );
    }

    const prison = await this.prisma.prison.findUnique({
      where: { id: data.prisonId },
    });

    if (!prison || !prison.isActive) {
      throw new NotFoundException('Active prison not found');
    }

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          const existing =
            await tx.gateDutyAssignment.findFirst({
              where: {
                staffId: data.staffId,
                prisonId: data.prisonId,
                dutyDate: {
                  gte: dutyDate,
                  lt: nextDayStart,
                },
                shift: data.shift,
                isActive: true,
              },
            });

          if (existing) {
            throw new BadRequestException(
              'This staff member already has an active assignment for that shift',
            );
          }

          return tx.gateDutyAssignment.create({
            data: {
              staffId: data.staffId,
              prisonId: data.prisonId,
              dutyDate,
              shift: data.shift,
              assignedById: data.assignedById,
            },
            include: {
              staff: {
                select: {
                  id: true,
                  fullName: true,
                  email: true,
                },
              },
              prison: {
                select: {
                  id: true,
                  name: true,
                },
              },
            },
          });
        },
        {
          isolationLevel:
            Prisma.TransactionIsolationLevel.Serializable,
        },
      );
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2034'
      ) {
        throw new BadRequestException(
          'This assignment conflicts with another request. Refresh and try again.',
        );
      }

      throw error;
    }
  }

async findAll() {
  const assignments =
    await this.prisma.gateDutyAssignment.findMany({
      include: {
        staff: {
          select: {
            id: true,
            fullName: true,
            email: true,
            isActive: true,
          },
        },
        prison: {
          select: {
            id: true,
            name: true,
          },
        },
      },
      orderBy: [
        { dutyDate: 'desc' },
        { createdAt: 'desc' },
      ],
    });

return assignments.map((assignment) => ({
  ...assignment,
  dutyHours: SHIFT_SCHEDULE[assignment.shift],
  dutyStatus: this.getDutyStatus(assignment),
}));
}

  async cancelAssignment(
    id: string,
    cancelledById: string,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const assignment =
        await tx.gateDutyAssignment.findUnique({
          where: { id },
        });

      if (!assignment) {
        throw new NotFoundException(
          'Gate duty assignment not found',
        );
      }

      if (!assignment.isActive) {
        throw new BadRequestException(
          'This assignment has already been cancelled',
        );
      }

      const result =
        await tx.gateDutyAssignment.updateMany({
          where: {
            id,
            isActive: true,
          },
          data: {
            isActive: false,
          },
        });

      if (result.count !== 1) {
        throw new BadRequestException(
          'This assignment has already been processed',
        );
      }

      await tx.auditLog.create({
        data: {
          userId: cancelledById,
          action: 'GATE_DUTY_CANCELLED',
          entity: 'GateDutyAssignment',
          entityId: id,
          details: JSON.stringify({
            staffId: assignment.staffId,
            prisonId: assignment.prisonId,
            dutyDate: assignment.dutyDate.toISOString(),
            shift: assignment.shift,
          }),
        },
      });

      return {
        message:
          'Gate duty assignment cancelled successfully',
        assignmentId: id,
      };
    });
  }

 async verifyActiveGateDuty(
  staffId: string,
  prisonId: string,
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

  if (staff.role.name !== 'GATE_GUARD') {
    throw new ForbiddenException(
      'Only gate guards can perform gate operations',
    );
  }

  if (staff.prisonId !== prisonId) {
    throw new ForbiddenException(
      'You are not assigned to this prison',
    );
  }

  const prison = await this.prisma.prison.findUnique({
    where: { id: prisonId },
  });

  if (!prison || !prison.isActive) {
    throw new ForbiddenException(
      'This prison is inactive or does not exist',
    );
  }

  const now = new Date();

  const todayString = formatInTimeZone(
    now,
    TIME_ZONE,
    'yyyy-MM-dd',
  );

  const currentHour = Number(
    formatInTimeZone(now, TIME_ZONE, 'HH'),
  );

  const currentMinute = Number(
    formatInTimeZone(now, TIME_ZONE, 'mm'),
  );

  const currentTime =
    currentHour * 60 + currentMinute;

  let expectedShift: $Enums.GateShift;
  let assignmentDate = todayString;

  if (currentTime >= 1320) {
    // 22:00 onwards: NIGHT shift starts today.
    expectedShift = $Enums.GateShift.NIGHT;
  } else if (currentTime < 360) {
    // Before 06:00: previous day's NIGHT shift.
    expectedShift = $Enums.GateShift.NIGHT;

    const previousDate = new Date(
      `${todayString}T00:00:00.000Z`,
    );

    previousDate.setUTCDate(
      previousDate.getUTCDate() - 1,
    );

    assignmentDate = previousDate
      .toISOString()
      .slice(0, 10);
  } else if (currentTime < 840) {
    // 06:00 - 13:59
    expectedShift = $Enums.GateShift.MORNING;
  } else {
    // 14:00 - 21:59
    expectedShift = $Enums.GateShift.AFTERNOON;
  }

  const nextDate = new Date(
    `${assignmentDate}T00:00:00.000Z`,
  );

  nextDate.setUTCDate(
    nextDate.getUTCDate() + 1,
  );

  const nextDateString = nextDate
    .toISOString()
    .slice(0, 10);

  const assignmentStart = fromZonedTime(
    `${assignmentDate}T00:00:00`,
    TIME_ZONE,
  );

  const assignmentEnd = fromZonedTime(
    `${nextDateString}T00:00:00`,
    TIME_ZONE,
  );

  const assignment =
    await this.prisma.gateDutyAssignment.findFirst({
      where: {
        staffId,
        prisonId,
        dutyDate: {
          gte: assignmentStart,
          lt: assignmentEnd,
        },
        shift: expectedShift,
        isActive: true,
      },
    });

  if (!assignment) {
    throw new ForbiddenException(
      'Your gate duty is not active at this time. You are not assigned to the current shift.',
    );
  }

  return {
    ...assignment,
    dutyHours: SHIFT_SCHEDULE[assignment.shift],
  };
}


  // GATE DUTY REPORT
  async getGateDutyReport(
    requesterId: string,
    requestedPrisonId?: string,
    startDate?: string,
    endDate?: string,
  ) {
    const requester = await this.prisma.user.findUnique({
      where: { id: requesterId },
      include: { role: true },
    });

    if (!requester || !requester.isActive) {
      throw new ForbiddenException(
        'Your account is inactive or does not exist',
      );
    }

    const role = requester.role.name;

    if (!['ADMIN', 'PRISON_OFFICER'].includes(role)) {
      throw new ForbiddenException(
        'You are not authorized to view gate duty reports',
      );
    }

    let prisonId: string | undefined;

    if (role === 'PRISON_OFFICER') {
      if (!requester.prisonId) {
        throw new ForbiddenException(
          'You are not assigned to a prison',
        );
      }

      if (
        requestedPrisonId &&
        requestedPrisonId !== requester.prisonId
      ) {
        throw new ForbiddenException(
          'You cannot view reports for another prison',
        );
      }

      prisonId = requester.prisonId;
    } else {
      prisonId = requestedPrisonId;
    }

    // Default to today's date when dates are not supplied.
    const today = formatInTimeZone(
      new Date(),
      TIME_ZONE,
      'yyyy-MM-dd',
    );

    const fromDate = startDate || today;
    const toDate = endDate || fromDate;

    const isValidDate = (value: string) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return false;
      }

      const parsed = new Date(
        `${value}T00:00:00.000Z`,
      );

      return (
        !Number.isNaN(parsed.getTime()) &&
        parsed.toISOString().slice(0, 10) === value
      );
    };

    if (!isValidDate(fromDate) || !isValidDate(toDate)) {
      throw new BadRequestException(
        'Invalid date. Use YYYY-MM-DD',
      );
    }

    if (fromDate > toDate) {
      throw new BadRequestException(
        'Start date cannot be after end date',
      );
    }

    const startOfPeriod = fromZonedTime(
      `${fromDate}T00:00:00`,
      TIME_ZONE,
    );

    const dayAfterEnd = new Date(
      `${toDate}T00:00:00.000Z`,
    );

    dayAfterEnd.setUTCDate(
      dayAfterEnd.getUTCDate() + 1,
    );

    const dayAfterEndString = dayAfterEnd
      .toISOString()
      .slice(0, 10);

    const endOfPeriod = fromZonedTime(
      `${dayAfterEndString}T00:00:00`,
      TIME_ZONE,
    );

    // Retrieve gate duty assignments.
    const assignments =
      await this.prisma.gateDutyAssignment.findMany({
        where: {
          dutyDate: {
            gte: startOfPeriod,
            lt: endOfPeriod,
          },
          ...(prisonId ? { prisonId } : {}),
        },
        include: {
          staff: {
            select: {
              id: true,
              fullName: true,
              email: true,
              isActive: true,
            },
          },
          prison: {
            select: {
              id: true,
              name: true,
            },
          },
        },
        orderBy: [
          { dutyDate: 'asc' },
          { shift: 'asc' },
        ],
      });

    // Retrieve visitor gate activity during the period.
    const activities = await this.prisma.visit.findMany({
      where: {
        inmate: {
          isActive: true,
          ...(prisonId ? { prisonId } : {}),
        },
        OR: [
          {
            checkedInAt: {
              gte: startOfPeriod,
              lt: endOfPeriod,
            },
          },
          {
            checkedOutAt: {
              gte: startOfPeriod,
              lt: endOfPeriod,
            },
          },
        ],
      },
      select: {
        id: true,
        status: true,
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
            fullName: true,
            inmateNumber: true,
            prison: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
      },
      orderBy: {
        checkedInAt: 'asc',
      },
    });

    const totalCheckedIn = activities.filter(
      (activity) =>
        activity.checkedInAt !== null &&
        activity.checkedInAt >= startOfPeriod &&
        activity.checkedInAt < endOfPeriod,
    ).length;

    const totalCheckedOut = activities.filter(
      (activity) =>
        activity.checkedOutAt !== null &&
        activity.checkedOutAt >= startOfPeriod &&
        activity.checkedOutAt < endOfPeriod,
    ).length;

    return {
      message: 'Gate duty report retrieved successfully',
      period: {
        startDate: fromDate,
        endDate: toDate,
      },
      summary: {
        totalAssignments: assignments.length,
        activeAssignments: assignments.filter(
          (assignment) => assignment.isActive,
        ).length,
        cancelledAssignments: assignments.filter(
          (assignment) => !assignment.isActive,
        ).length,
        totalCheckedIn,
        totalCheckedOut,
      },
      assignments: assignments.map((assignment) => ({
        ...assignment,
        dutyHours: SHIFT_SCHEDULE[assignment.shift],
      })),
      activities,
    };
  }

  private getDutyStatus(assignment: {
  isActive: boolean;
  dutyDate: Date;
  shift: keyof typeof SHIFT_SCHEDULE;
}): 'ACTIVE' | 'ENDED' | 'CANCELLED' {
  if (!assignment.isActive) {
    return 'CANCELLED';
  }

  const dutyDate = formatInTimeZone(
    assignment.dutyDate,
    TIME_ZONE,
    'yyyy-MM-dd',
  );

  let endDate = dutyDate;

  // Night shift ends the following calendar day.
  if (assignment.shift === 'NIGHT') {
    const nextDay = new Date(`${dutyDate}T00:00:00.000Z`);
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    endDate = nextDay.toISOString().slice(0, 10);
  }

  const endTime = SHIFT_SCHEDULE[assignment.shift].end;

  const dutyEnd = fromZonedTime(
    `${endDate}T${endTime}:00`,
    TIME_ZONE,
  );

  return new Date() >= dutyEnd ? 'ENDED' : 'ACTIVE';
}

}
