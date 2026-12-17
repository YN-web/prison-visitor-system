import {
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  fromZonedTime,
  formatInTimeZone,
} from 'date-fns-tz';

const TIME_ZONE = 'Africa/Kigali';

@Injectable()
export class ManagementService {
  constructor(private readonly prisma: PrismaService) {}

  async getDashboardStats(user: {
    userId: string;
    email: string;
    role: string;
  }) {
    let prisonId: string | null = null;

    if (user.role !== 'ADMIN') {
      const staff = await this.prisma.user.findUnique({
        where: { id: user.userId },
        select: {
          prisonId: true,
          isActive: true,
        },
      });

      if (!staff || !staff.isActive) {
        throw new ForbiddenException(
          'Your staff account is inactive or unavailable',
        );
      }

      if (!staff.prisonId) {
        throw new ForbiddenException(
          'You are not assigned to a prison',
        );
      }

      prisonId = staff.prisonId;
    }

    const visitFilter = prisonId
      ? { inmate: { prisonId } }
      : {};

    const visitorFilter = prisonId
      ? {
          visits: {
            some: {
              inmate: { prisonId },
            },
          },
        }
      : {};

    // Calculate today's boundaries using Kigali time.
    const todayKigali = formatInTimeZone(
      new Date(),
      TIME_ZONE,
      'yyyy-MM-dd',
    );

    const startOfDay = fromZonedTime(
      `${todayKigali}T00:00:00`,
      TIME_ZONE,
    );

    const endOfDay = fromZonedTime(
      `${todayKigali}T23:59:59.999`,
      TIME_ZONE,
    );

    const [
      totalVisitors,
      todaysVisits,
      pendingRequests,
      approvedVisits,
      checkedIn,
      completed,
      rejected,
      noShows,
      cancelled,
    ] = await Promise.all([
      this.prisma.visitorProfile.count({
        where: visitorFilter,
      }),

      this.prisma.visit.count({
        where: {
          ...visitFilter,
          visitDate: {
            gte: startOfDay,
            lte: endOfDay,
          },
        },
      }),

      this.prisma.visit.count({
        where: {
          ...visitFilter,
          status: 'PENDING',
        },
      }),

      this.prisma.visit.count({
        where: {
          ...visitFilter,
          status: 'APPROVED',
        },
      }),

      this.prisma.visit.count({
        where: {
          ...visitFilter,
          status: 'CHECKED_IN',
        },
      }),

      this.prisma.visit.count({
        where: {
          ...visitFilter,
          status: 'COMPLETED',
        },
      }),

      this.prisma.visit.count({
        where: {
          ...visitFilter,
          status: 'REJECTED',
        },
      }),

      this.prisma.visit.count({
        where: {
          ...visitFilter,
          status: 'NO_SHOW',
        },
      }),

      this.prisma.visit.count({
        where: {
          ...visitFilter,
          status: 'CANCELLED',
        },
      }),
    ]);

    return {
      totalVisitors,
      todaysVisits,
      pendingRequests,
      approvedVisits,
      checkedIn,
      completed,
      rejected,
      noShows,
      cancelled,
    };
  }
}