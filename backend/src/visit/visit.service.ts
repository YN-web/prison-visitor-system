import {
      BadRequestException,
        ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateVisitDto } from './dto/create-visit.dto';
import { fromZonedTime } from 'date-fns-tz';

@Injectable()
export class VisitService {
  constructor(private readonly prisma: PrismaService) {}
  private async getStaffPrisonScope(staffUserId: string) {
  const staff = await this.prisma.user.findUnique({
    where: { id: staffUserId },
    select: {
      prisonId: true,
      role: {
        select: {
          name: true,
        },
      },
    },
  });

  if (!staff) {
    throw new NotFoundException('Staff account not found');
  }

  // ADMIN can manage visits across all prisons.
  if (staff.role.name === 'ADMIN') {
    return null;
  }

  if (!staff.prisonId) {
    throw new ForbiddenException(
      'You are not assigned to a prison',
    );
  }

  return staff.prisonId;
}

  async createVisit(userId: string, createVisitDto: CreateVisitDto) {
    const { inmateId, visitDate, slotId, purpose } = createVisitDto;
    const requestedDate = fromZonedTime(
  visitDate,
  'Africa/Kigali',
);
if (requestedDate <= new Date()) {
  throw new BadRequestException(
    'Visit date must be in the future',
  );
}

const rwandaDate = new Date(
  requestedDate.toLocaleString('en-US', {
    timeZone: 'Africa/Kigali',
  }),
);

const hours = rwandaDate.getHours();
const minutes = rwandaDate.getMinutes();

const timeInMinutes = hours * 60 + minutes;

const openingTime = 9 * 60;
const closingTime = 17 * 60;

if (
  timeInMinutes < openingTime ||
  timeInMinutes > closingTime
) {
  throw new BadRequestException(
    'Visit time must be between 09:00 and 17:00 Rwanda time',
  );
}

    // Find the visitor profile of the logged-in user
    const visitor = await this.prisma.visitorProfile.findUnique({
      where: {
        userId,
      },
    });

    if (!visitor) {
      throw new NotFoundException(
        'Visitor profile not found',
      );
    }

    // Check that the inmate exists
    const inmate = await this.prisma.inmate.findUnique({
      where: {
        id: inmateId,
      },
    });

    if (!inmate) {
      throw new NotFoundException(
        'Inmate not found',
      );
    }

    // Create the visit request
    const visit = await this.prisma.visit.create({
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
      },
    });

    return {
      message: 'Visit request submitted successfully',
      visit,
    };
  }

  async findMyVisits(userId: string) {
  const visitor = await this.prisma.visitorProfile.findUnique({
    where: { userId },
  });

  if (!visitor) {
    throw new NotFoundException('Visitor profile not found');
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

async cancelVisit(visitId: string, userId: string) {
  const visitor = await this.prisma.visitorProfile.findUnique({
    where: { userId },
  });

  if (!visitor) {
    throw new NotFoundException('Visitor profile not found');
  }

  const visit = await this.prisma.visit.findUnique({
    where: { id: visitId },
  });

  if (!visit) {
    throw new NotFoundException('Visit not found');
  }

  if (visit.visitorId !== visitor.id) {
    throw new BadRequestException(
      'You can only cancel your own visit requests',
    );
  }

  if (visit.status !== 'PENDING') {
    throw new BadRequestException(
      'Only pending visit requests can be cancelled',
    );
  }

  return this.prisma.visit.update({
    where: { id: visitId },
    data: {
      status: 'CANCELLED',
    },
  });
}

async deleteVisit(visitId: string, userId: string) {
  const visitor = await this.prisma.visitorProfile.findUnique({
    where: { userId },
  });

  if (!visitor) {
    throw new NotFoundException('Visitor profile not found');
  }

  const visit = await this.prisma.visit.findUnique({
    where: { id: visitId },
  });

  if (!visit) {
    throw new NotFoundException('Visit not found');
  }

  if (visit.visitorId !== visitor.id) {
    throw new BadRequestException(
      'You can only delete your own visit requests',
    );
  }

  if (visit.status !== 'PENDING') {
    throw new BadRequestException(
      'Only pending visit requests can be deleted',
    );
  }

  await this.prisma.visit.delete({
    where: { id: visitId },
  });

  return {
    message: 'Visit request deleted successfully',
  };
}

async getMyVisitStats(userId: string) {
  const visitor = await this.prisma.visitorProfile.findUnique({
    where: { userId },
  });

  if (!visitor) {
    throw new NotFoundException('Visitor profile not found');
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
  };
}

async findPendingVisits(staffUserId: string) {
  const prisonId = await this.getStaffPrisonScope(staffUserId);

  return this.prisma.visit.findMany({
    where: {
      status: 'PENDING',
      ...(prisonId ? { inmate: { prisonId } } : {}),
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
    },
    orderBy: {
      createdAt: 'asc',
    },
  });
}

async approveVisit(visitId: string, staffUserId: string) {
  const prisonId = await this.getStaffPrisonScope(staffUserId);

  const visit = await this.prisma.visit.findFirst({
    where: {
      id: visitId,
      ...(prisonId ? { inmate: { prisonId } } : {}),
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

  return this.prisma.visit.update({
    where: { id: visitId },
    data: {
      status: 'APPROVED',
      approvedById: staffUserId,
      approvedAt: new Date(),
      rejectionReason: null,
    },
    include: {
      inmate: true,
      visitor: true,
    },
  });
}

async rejectVisit(
  visitId: string,
  staffUserId: string,
  rejectionReason: string,
) {
  const prisonId = await this.getStaffPrisonScope(staffUserId);

  const visit = await this.prisma.visit.findFirst({
    where: {
      id: visitId,
      ...(prisonId ? { inmate: { prisonId } } : {}),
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

  return this.prisma.visit.update({
    where: { id: visitId },
    data: {
      status: 'REJECTED',
      approvedById: staffUserId,
      rejectionReason,
    },
    include: {
      inmate: true,
      visitor: true,
    },
  });
}
}