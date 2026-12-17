import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { CreateVisitSlotDto } from './dto/create-visit-slot.dto';
import { UpdateVisitSlotDto } from './dto/update-visit-slot.dto';
import { fromZonedTime, formatInTimeZone } from 'date-fns-tz';

const TIME_ZONE = 'Africa/Kigali';

@Injectable()
export class VisitSlotsService {
  constructor(private readonly prisma: PrismaService) {}

  private async getStaffPrisonScope(staffId: string) {
    const staff = await this.prisma.user.findUnique({
      where: { id: staffId },
      select: {
        prisonId: true,
        isActive: true,
        role: { select: { name: true } },
      },
    });

    if (!staff || !staff.isActive) {
      throw new ForbiddenException('Staff account is inactive or not found');
    }

    if (staff.role.name === 'ADMIN') {
      return null;
    }

    if (!['SUPERINTENDENT', 'PRISON_OFFICER'].includes(staff.role.name)) {
      throw new ForbiddenException(
        'You are not allowed to manage visit slots',
      );
    }

    if (!staff.prisonId) {
      throw new ForbiddenException('You are not assigned to a prison');
    }

    return staff.prisonId;
  }

  private validateSlotTimes(
    startTime: Date,
    endTime: Date,
    requireFuture = true,
  ) {
    if (
      Number.isNaN(startTime.getTime()) ||
      Number.isNaN(endTime.getTime())
    ) {
      throw new BadRequestException('Invalid slot date or time');
    }

    if (endTime <= startTime) {
      throw new BadRequestException(
        'Slot end time must be after start time',
      );
    }

    const startDate = formatInTimeZone(
      startTime,
      TIME_ZONE,
      'yyyy-MM-dd',
    );

    const endDate = formatInTimeZone(
      endTime,
      TIME_ZONE,
      'yyyy-MM-dd',
    );

    if (startDate !== endDate) {
      throw new BadRequestException(
        'A visit slot must start and end on the same date',
      );
    }

    const startMinutes = Number(
      formatInTimeZone(startTime, TIME_ZONE, 'HH'),
    ) * 60 + Number(formatInTimeZone(startTime, TIME_ZONE, 'mm'));

    const endMinutes = Number(
      formatInTimeZone(endTime, TIME_ZONE, 'HH'),
    ) * 60 + Number(formatInTimeZone(endTime, TIME_ZONE, 'mm'));

    if (startMinutes < 540 || endMinutes > 1020) {
      throw new BadRequestException(
        'Visit slots must be within 09:00 and 17:00 Rwanda time',
      );
    }

    if (requireFuture && startTime <= new Date()) {
      throw new BadRequestException(
        'Visit slot must be scheduled in the future',
      );
    }
  }

  async create(dto: CreateVisitSlotDto, staffId: string) {
    const prisonScope = await this.getStaffPrisonScope(staffId);

    if (prisonScope && prisonScope !== dto.prisonId) {
      throw new ForbiddenException(
        'You can only create slots for your assigned prison',
      );
    }

    const prison = await this.prisma.prison.findUnique({
      where: { id: dto.prisonId },
    });

    if (!prison || !prison.isActive) {
      throw new NotFoundException('Active prison not found');
    }

    const startTime = new Date(dto.startTime);
    const endTime = new Date(dto.endTime);

    this.validateSlotTimes(startTime, endTime);

    return this.prisma.visitSlot.create({
      data: {
        prisonId: dto.prisonId,
        startTime,
        endTime,
        capacity: dto.capacity,
      },
    });
  }

  async findAll(prisonId: string, date?: string) {
    if (!prisonId) {
      throw new BadRequestException('Prison ID is required');
    }

    const prison = await this.prisma.prison.findFirst({
      where: { id: prisonId, isActive: true },
    });

    if (!prison) {
      throw new NotFoundException('Active prison not found');
    }

    let startOfDay: Date | undefined;
    let endOfDay: Date | undefined;

    if (date) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        throw new BadRequestException(
          'Date must use YYYY-MM-DD format',
        );
      }

      startOfDay = fromZonedTime(
        `${date}T00:00:00`,
        TIME_ZONE,
      );

      endOfDay = fromZonedTime(
        `${date}T00:00:00`,
        TIME_ZONE,
      );

      endOfDay.setUTCDate(endOfDay.getUTCDate() + 1);
    }

    const slots = await this.prisma.visitSlot.findMany({
      where: {
        prisonId,
        isActive: true,
        ...(startOfDay && endOfDay
          ? {
              startTime: {
                gte: startOfDay,
                lt: endOfDay,
              },
            }
          : {}),
      },
      orderBy: { startTime: 'asc' },
    });

    return Promise.all(
      slots.map(async (slot) => {
        const bookedCount = await this.prisma.visit.count({
          where: {
            slotId: slot.id,
            status: {
              notIn: ['REJECTED', 'CANCELLED'],
            },
          },
        });

        return {
          ...slot,
          bookedCount,
          remainingCapacity: Math.max(
            0,
            slot.capacity - bookedCount,
          ),
        };
      }),
    );
  }

  async findOne(id: string) {
    const slot = await this.prisma.visitSlot.findFirst({
      where: { id, isActive: true },
      include: { prison: true },
    });

    if (!slot) {
      throw new NotFoundException('Active visit slot not found');
    }

    const bookedCount = await this.prisma.visit.count({
      where: {
        slotId: id,
        status: { notIn: ['REJECTED', 'CANCELLED'] },
      },
    });

    return {
      ...slot,
      bookedCount,
      remainingCapacity: Math.max(
        0,
        slot.capacity - bookedCount,
      ),
    };
  }

  async update(
    id: string,
    dto: UpdateVisitSlotDto,
    staffId: string,
  ) {
    const prisonScope = await this.getStaffPrisonScope(staffId);

    const slot = await this.prisma.visitSlot.findUnique({
      where: { id },
    });

    if (!slot) {
      throw new NotFoundException('Visit slot not found');
    }

    if (prisonScope && prisonScope !== slot.prisonId) {
      throw new ForbiddenException(
        'You cannot update slots belonging to another prison',
      );
    }

    if (dto.prisonId && dto.prisonId !== slot.prisonId) {
      throw new BadRequestException(
        'A visit slot cannot be moved to another prison',
      );
    }

    const startTime = dto.startTime
      ? new Date(dto.startTime)
      : slot.startTime;

    const endTime = dto.endTime
      ? new Date(dto.endTime)
      : slot.endTime;

    const capacity = dto.capacity ?? slot.capacity;

    this.validateSlotTimes(
      startTime,
      endTime,
      dto.startTime !== undefined || dto.endTime !== undefined,
    );

    const bookedCount = await this.prisma.visit.count({
      where: {
        slotId: id,
        status: { notIn: ['REJECTED', 'CANCELLED'] },
      },
    });

    if (capacity < bookedCount) {
      throw new ConflictException(
        `Capacity cannot be lower than existing bookings (${bookedCount})`,
      );
    }

    return this.prisma.visitSlot.update({
      where: { id },
      data: {
        startTime,
        endTime,
        capacity,
      },
    });
  }

  async deactivate(id: string, staffId: string) {
    const prisonScope = await this.getStaffPrisonScope(staffId);

    const slot = await this.prisma.visitSlot.findUnique({
      where: { id },
    });

    if (!slot) {
      throw new NotFoundException('Visit slot not found');
    }

    if (prisonScope && prisonScope !== slot.prisonId) {
      throw new ForbiddenException(
        'You cannot deactivate slots belonging to another prison',
      );
    }

    const futureBookings = await this.prisma.visit.count({
      where: {
        slotId: id,
        visitDate: { gte: new Date() },
        status: { in: ['PENDING', 'APPROVED'] },
      },
    });

    if (futureBookings > 0) {
      throw new ConflictException(
        'This slot has future pending or approved visits. Resolve those visits before deactivating it.',
      );
    }

    if (!slot.isActive) {
      throw new BadRequestException('Visit slot is already inactive');
    }

    return this.prisma.visitSlot.update({
      where: { id },
      data: { isActive: false },
    });
  }
}