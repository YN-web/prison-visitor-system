import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateInmateDto } from './dto/create-inmate.dto';

@Injectable()
export class InmateService {
  constructor(private readonly prisma: PrismaService) {}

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

    if (!staff) {
      throw new NotFoundException('Staff account not found');
    }

    if (!staff.isActive) {
  throw new ForbiddenException(
    'Your account is inactive',
  );
}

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

  async create(
    createInmateDto: CreateInmateDto,
    staffUserId: string,
  ) {
    const prisonScope =
      await this.getStaffPrisonScope(staffUserId);

    const { inmateNumber, fullName, prisonId } =
      createInmateDto;

    if (prisonScope && prisonId !== prisonScope) {
      throw new ForbiddenException(
        'You can only register inmates in your assigned prison',
      );
    }

    const prison = await this.prisma.prison.findUnique({
      where: { id: prisonId },
    });

    if (!prison) {
      throw new NotFoundException('Prison not found');
    }

    return this.prisma.inmate.create({
      data: {
        inmateNumber,
        fullName,
        prisonId,
      },
    });
  }

  async findAll(staffUserId: string) {
    const prisonId =
      await this.getStaffPrisonScope(staffUserId);

    return this.prisma.inmate.findMany({
      where: {
        isActive: true,
        ...(prisonId ? { prisonId } : {}),
      },
      include: {
        prison: true,
      },
      orderBy: {
        fullName: 'asc',
      },
    });
    
  }
  

  async search(query: string, staffUserId: string) {
    const search = query?.trim();

    if (!search || search.length < 2) {
      throw new BadRequestException(
        'Search must contain at least 2 characters',
      );
    }

    const prisonId =
      await this.getStaffPrisonScope(staffUserId);

    return this.prisma.inmate.findMany({
      where: {
        isActive: true,
        ...(prisonId ? { prisonId } : {}),
        OR: [
          {
            fullName: {
              contains: search,
            },
          },
          {
            inmateNumber: {
              contains: search,
            },
          },
        ],
      },
      include: {
        prison: true,
      },
      orderBy: {
        fullName: 'asc',
      },
      take: 20,
    });
  }

  async findOne(id: string, staffUserId: string) {
    const prisonId =
      await this.getStaffPrisonScope(staffUserId);

    const inmate = await this.prisma.inmate.findFirst({
      where: {
        id,
        ...(prisonId ? { prisonId } : {}),
      },
      include: {
        prison: true,
      },
    });

    if (!inmate) {
      throw new NotFoundException('Inmate not found');
    }

    return inmate;
  }
}