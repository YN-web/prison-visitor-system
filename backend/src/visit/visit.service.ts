
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { Prisma } from '@prisma/client';
import { fromZonedTime } from 'date-fns-tz';

import { PrismaService } from '../prisma/prisma.service';
import { CreateVisitDto } from './dto/create-visit.dto';
import { NotificationsService } from '../notifications/notifications.service';

const TIME_ZONE = 'Africa/Kigali';

@Injectable()
export class VisitService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
  ) {}

  /**
   * Gets the prison assigned to a staff member.
   * ADMIN can manage visits across all prisons.
   * Only PRISON_OFFICER and SUPERINTENDENT can manage visit requests.
   */
  private async getStaffPrisonScope(staffUserId: string) {
    const staff = await this.prisma.user.findUnique({
      where: { id: staffUserId },
      select: {
        isActive: true,
        prisonId: true,
        role: {
          select: {
            name: true,
          },
        },
      },
    });

    if (!staff || !staff.isActive) {
      throw new ForbiddenException(
        'Inactive or unavailable staff account',
      );
    }

    if (staff.role.name === 'ADMIN') {
      return null;
    }

    if (
      !['PRISON_OFFICER', 'SUPERINTENDENT'].includes(
        staff.role.name,
      )
    ) {
      throw new ForbiddenException(
        'You are not authorized to manage visit requests',
      );
    }

    if (!staff.prisonId) {
      throw new ForbiddenException(
        'You are not assigned to a prison',
      );
    }

    return staff.prisonId;
  }

  /**
   * Creates a visit request.
   */
  async createVisit(
    userId: string,
    createVisitDto: CreateVisitDto,
  ) {
    const { inmateId, visitDate, slotId, purpose } = createVisitDto;

    const requestedDate = fromZonedTime(
      visitDate,
      TIME_ZONE,
    );

    if (Number.isNaN(requestedDate.getTime())) {
      throw new BadRequestException('Invalid visit date');
    }

    if (requestedDate <= new Date()) {
      throw new BadRequestException(
        'Visit date must be in the future',
      );
    }

    // Check Rwanda visiting hours.
    const timeParts = new Intl.DateTimeFormat('en-GB', {
      timeZone: TIME_ZONE,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(requestedDate);

    const hour = Number(
      timeParts.find((part) => part.type === 'hour')?.value,
    );

    const minute = Number(
      timeParts.find((part) => part.type === 'minute')?.value,
    );

    const timeInMinutes = hour * 60 + minute;

    if (
      timeInMinutes < 9 * 60 ||
      timeInMinutes >= 17 * 60
    ) {
      throw new BadRequestException(
        'Visit time must be between 09:00 and 17:00 Rwanda time',
      );
    }

    // Verify visitor profile.
    const visitor =
      await this.prisma.visitorProfile.findUnique({
        where: { userId },
        include: {
          user: {
            select: {
              isActive: true,
            },
          },
        },
      });

    if (!visitor || !visitor.user.isActive) {
      throw new ForbiddenException(
        'Active visitor profile not found',
      );
    }

    try {
      const visit = await this.prisma.$transaction(
        async (tx) => {
          // Verify inmate and prison.
          const inmate = await tx.inmate.findUnique({
            where: { id: inmateId },
            include: { prison: true },
          });

          if (!inmate || !inmate.isActive) {
            throw new NotFoundException(
              'Active inmate not found',
            );
          }

          if (!inmate.prison.isActive) {
            throw new BadRequestException(
              'This prison is currently inactive',
            );
          }

          // Verify selected slot.
          const slot = await tx.visitSlot.findUnique({
            where: { id: slotId },
          });

          if (!slot || !slot.isActive) {
            throw new NotFoundException(
              'Active visit slot not found',
            );
          }

          if (slot.prisonId !== inmate.prisonId) {
            throw new BadRequestException(
              'The selected slot does not belong to the inmate prison',
            );
          }

          if (
            requestedDate < slot.startTime ||
            requestedDate >= slot.endTime
          ) {
            throw new BadRequestException(
              'The requested visit time is outside the selected slot',
            );
          }

          // Prevent duplicate active applications.
          const existingVisit = await tx.visit.findFirst({
            where: {
              visitorId: visitor.id,
              inmateId,
              slotId,
              status: {
                notIn: ['REJECTED', 'CANCELLED'],
              },
            },
          });

          if (existingVisit) {
            throw new ConflictException(
              'You already have an active application for this inmate and time slot',
            );
          }

          // Check slot capacity.
          const bookedCount = await tx.visit.count({
            where: {
              slotId,
              status: {
                notIn: ['REJECTED', 'CANCELLED'],
              },
            },
          });

          if (bookedCount >= slot.capacity) {
            throw new ConflictException(
              'This visit slot is fully booked',
            );
          }

          // Create the visit.
          return tx.visit.create({
            data: {
              visitorId: visitor.id,
              inmateId,
              visitDate: requestedDate,
              slotId,
              purpose,
            },
            include: {
              inmate: true,
              visitor: true,
              slot: true,
            },
          });
        },
        {
          isolationLevel:
            Prisma.TransactionIsolationLevel.Serializable,
        },
      );

      // Notify visitor after successful booking.
      await this.notificationsService.create(
        userId,
        'Visit Request Submitted',
        `Your visit request for inmate ${visit.inmate.fullName} has been submitted successfully and is awaiting approval.`,
      );

      return {
        message: 'Visit request submitted successfully',
        visit,
      };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2034'
      ) {
        throw new ConflictException(
          'Another booking was processed at the same time. Please try again.',
        );
      }

      throw error;
    }
  }

  /**
   * Gets visits belonging to the logged-in visitor.
   */
  async findMyVisits(userId: string) {
    const visitor =
      await this.prisma.visitorProfile.findUnique({
        where: { userId },
      });

    if (!visitor) {
      throw new NotFoundException(
        'Visitor profile not found',
      );
    }

    return this.prisma.visit.findMany({
      where: {
        visitorId: visitor.id,
      },
      include: {
        inmate: {
          select: {
            id: true,
            inmateNumber: true,
            fullName: true,
          },
        },
        slot: true,
      },
      orderBy: {
        visitDate: 'desc',
      },
    });
  }

  /**
   * Cancels a pending visit request.
   */
  async cancelVisit(visitId: string, userId: string) {
    const visitor =
      await this.prisma.visitorProfile.findUnique({
        where: { userId },
      });

    if (!visitor) {
      throw new NotFoundException(
        'Visitor profile not found',
      );
    }

    const result = await this.prisma.visit.updateMany({
      where: {
        id: visitId,
        visitorId: visitor.id,
        status: 'PENDING',
      },
      data: {
        status: 'CANCELLED',
      },
    });

    if (result.count === 0) {
      const visit = await this.prisma.visit.findUnique({
        where: { id: visitId },
        select: {
          visitorId: true,
          status: true,
        },
      });

      if (!visit) {
        throw new NotFoundException('Visit not found');
      }

      if (visit.visitorId !== visitor.id) {
        throw new ForbiddenException(
          'You can only manage your own visit requests',
        );
      }

      throw new BadRequestException(
        'Only pending visit requests can be cancelled',
      );
    }

    return {
      message: 'Visit request cancelled successfully',
    };
  }

  /**
   * Deletes a pending visit request.
   */
  async deleteVisit(visitId: string, userId: string) {
    const visitor =
      await this.prisma.visitorProfile.findUnique({
        where: { userId },
      });

    if (!visitor) {
      throw new NotFoundException(
        'Visitor profile not found',
      );
    }

    const result = await this.prisma.visit.deleteMany({
      where: {
        id: visitId,
        visitorId: visitor.id,
        status: 'PENDING',
      },
    });

    if (result.count === 0) {
      const visit = await this.prisma.visit.findUnique({
        where: { id: visitId },
        select: {
          visitorId: true,
          status: true,
        },
      });

      if (!visit) {
        throw new NotFoundException('Visit not found');
      }

      if (visit.visitorId !== visitor.id) {
        throw new ForbiddenException(
          'You can only manage your own visit requests',
        );
      }

      throw new BadRequestException(
        'Only pending visit requests can be deleted',
      );
    }

    return {
      message: 'Visit request deleted successfully',
    };
  }

  /**
   * Gets visit statistics for the logged-in visitor.
   */
  async getMyVisitStats(userId: string) {
    const visitor =
      await this.prisma.visitorProfile.findUnique({
        where: { userId },
      });

    if (!visitor) {
      throw new NotFoundException(
        'Visitor profile not found',
      );
    }

    const [
      pending,
      approved,
      completed,
      rejected,
    ] = await Promise.all([
      this.prisma.visit.count({
        where: {
          visitorId: visitor.id,
          status: 'PENDING',
        },
      }),

      this.prisma.visit.count({
        where: {
          visitorId: visitor.id,
          status: 'APPROVED',
        },
      }),

      this.prisma.visit.count({
        where: {
          visitorId: visitor.id,
          status: 'COMPLETED',
        },
      }),

      this.prisma.visit.count({
        where: {
          visitorId: visitor.id,
          status: 'REJECTED',
        },
      }),
    ]);

    return {
      pending,
      approved,
      completed,
      rejected,
      total: pending + approved + completed + rejected,
    };
  }

  /**
   * Gets pending visit requests for the staff member's prison.
   */
  async findPendingVisits(staffUserId: string) {
    const prisonId =
      await this.getStaffPrisonScope(staffUserId);

    return this.prisma.visit.findMany({
      where: {
        status: 'PENDING',
        ...(prisonId
          ? {
              inmate: {
                prisonId,
              },
            }
          : {}),
      },
      include: {
        visitor: {
          include: {
            user: {
              select: {
                id: true,
                fullName: true,
                email: true,
              },
            },
          },
        },
        inmate: true,
        slot: true,
      },
      orderBy: {
        createdAt: 'asc',
      },
    });
  }

  /**
   * Approves a pending visit request.
   */
  async approveVisit(
    visitId: string,
    staffUserId: string,
  ) {
    const prisonId =
      await this.getStaffPrisonScope(staffUserId);

    const visit = await this.prisma.visit.findFirst({
      where: {
        id: visitId,
        ...(prisonId
          ? {
              inmate: {
                prisonId,
              },
            }
          : {}),
      },
    });

    if (!visit) {
      throw new NotFoundException('Visit not found');
    }

    if (visit.status !== 'PENDING') {
      throw new BadRequestException(
        'Only pending visit requests can be approved',
      );
    }

    const result = await this.prisma.visit.updateMany({
      where: {
        id: visitId,
        status: 'PENDING',
        ...(prisonId
          ? {
              inmate: {
                prisonId,
              },
            }
          : {}),
      },
      data: {
        status: 'APPROVED',
        approvedById: staffUserId,
        approvedAt: new Date(),
        rejectionReason: null,
      },
    });

    if (result.count === 0) {
      throw new ConflictException(
        'This visit request has already been processed',
      );
    }

    const updatedVisit =
      await this.prisma.visit.findUniqueOrThrow({
        where: { id: visitId },
        include: {
          inmate: true,
          visitor: true,
        },
      });

    await this.notificationsService.create(
      updatedVisit.visitor.userId,
      'Visit Request Approved',
      `Your visit request for inmate ${updatedVisit.inmate.fullName} has been approved.`,
    );

    return {
      message: 'Visit request approved successfully',
      visit: updatedVisit,
    };
  }

  /**
   * Rejects a pending visit request.
   */
  async rejectVisit(
    visitId: string,
    staffUserId: string,
    rejectionReason: string,
  ) {
    const prisonId =
      await this.getStaffPrisonScope(staffUserId);

    const visit = await this.prisma.visit.findFirst({
      where: {
        id: visitId,
        ...(prisonId
          ? {
              inmate: {
                prisonId,
              },
            }
          : {}),
      },
    });

    if (!visit) {
      throw new NotFoundException('Visit not found');
    }

    if (visit.status !== 'PENDING') {
      throw new BadRequestException(
        'Only pending visit requests can be rejected',
      );
    }

    const result = await this.prisma.visit.updateMany({
      where: {
        id: visitId,
        status: 'PENDING',
        ...(prisonId
          ? {
              inmate: {
                prisonId,
              },
            }
          : {}),
      },
      data: {
        status: 'REJECTED',
        approvedById: staffUserId,
        rejectionReason,
      },
    });

    if (result.count === 0) {
      throw new ConflictException(
        'This visit request has already been processed',
      );
    }

    const updatedVisit =
      await this.prisma.visit.findUniqueOrThrow({
        where: { id: visitId },
        include: {
          inmate: true,
          visitor: true,
        },
      });

    await this.notificationsService.create(
      updatedVisit.visitor.userId,
      'Visit Request Rejected',
      `Your visit request for inmate ${updatedVisit.inmate.fullName} was rejected. Reason: ${rejectionReason}`,
    );

    return {
      message: 'Visit request rejected successfully',
      visit: updatedVisit,
    };
  }
}
