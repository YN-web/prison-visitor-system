
import {
  BadRequestException,
    ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateStaffDto } from './dto/create-staff.dto';
import * as bcrypt from 'bcrypt';
import { UpdateStaffDto } from './dto/update-staff.dto';
import { Prisma } from '@prisma/client';
@Injectable()
export class UserService {
  constructor(private readonly prisma: PrismaService) {}

  async createStaff(createStaffDto: CreateStaffDto) {
    const {
      fullName,
      nationalId,
      phoneNumber,
      email,
      password,
      roleName,
      prisonId,
    } = createStaffDto;

    // Restrict account creation to operational staff roles
    const allowedRoles = [
      'PRISON_OFFICER',
      'GATE_GUARD',
      'SUPERINTENDENT',
      'IT_SUPPORT',
    ];

    if (!allowedRoles.includes(roleName)) {
      throw new BadRequestException(
        'This role cannot be created through the staff endpoint',
      );
    }

    // Check whether the role exists
    const role = await this.prisma.role.findUnique({
      where: { name: roleName },
    });

    if (!role) {
      throw new NotFoundException('Role not found');
    }

    // Check whether the prison exists and is active
    const prison = await this.prisma.prison.findUnique({
      where: { id: prisonId },
    });

    if (!prison) {
      throw new NotFoundException('Prison not found');
    }

    if (!prison.isActive) {
      throw new BadRequestException(
        'Cannot assign staff to an inactive prison',
      );
    }

    // Check for duplicate user information
    const existingUser = await this.prisma.user.findFirst({
      where: {
        OR: [
          { nationalId },
          { phoneNumber },
          { email },
        ],
      },
    });

    if (existingUser) {
      throw new BadRequestException(
        'A user with this National ID, phone number, or email already exists',
      );
    }

    // Hash the password
    const passwordHash = await bcrypt.hash(password, 12);

    // Create the staff account and return safe information only
    const staff = await this.prisma.user.create({
      data: {
        fullName,
        nationalId,
        phoneNumber,
        email,
        passwordHash,
        roleId: role.id,
        prisonId,
      },
      select: {
        id: true,
        fullName: true,
        nationalId: true,
        phoneNumber: true,
        email: true,
        prisonId: true,
        isActive: true,
        createdAt: true,

        role: {
          select: {
            name: true,
          },
        },

        prison: {
          select: {
            name: true,
          },
        },
      },
    });

    return {
      message: 'Staff account created successfully',
      staff: {
        id: staff.id,
        fullName: staff.fullName,
        nationalId: staff.nationalId,
        phoneNumber: staff.phoneNumber,
        email: staff.email,
        role: staff.role.name,
        prison: staff.prison?.name ?? null,
        isActive: staff.isActive,
      },
    };
  }

  async findAllStaff() {
    const staff = await this.prisma.user.findMany({
      where: {
        role: {
          name: {
            not: 'VISITOR',
          },
        },
      },
      select: {
        id: true,
        fullName: true,
        email: true,
        phoneNumber: true,
        role: {
          select: {
            name: true,
          },
        },
        prison: {
          select: {
            name: true,
          },
        },
        isActive: true,
      },
      orderBy: {
        fullName: 'asc',
      },
    });

    return staff.map((user) => ({
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      phoneNumber: user.phoneNumber,
      role: user.role.name,
      prison: user.prison?.name ?? null,
      isActive: user.isActive,
    }));
  }

async updateStaff(id: string, dto: UpdateStaffDto) {
  const staff = await this.prisma.user.findUnique({
    where: { id },
    include: { role: true },
  });

  if (!staff || staff.role.name === 'VISITOR') {
    throw new NotFoundException('Staff account not found');
  }

  const data: Prisma.UserUpdateInput = {};

  if (dto.fullName !== undefined) {
    data.fullName = dto.fullName;
  }

  if (dto.email !== undefined) {
    data.email = dto.email;
  }

  if (dto.phoneNumber !== undefined) {
    data.phoneNumber = dto.phoneNumber;
  }

  let newRoleName = staff.role.name;
  let newPrisonId = staff.prisonId;

  if (dto.roleName !== undefined) {
    const allowedRoles = [
      'PRISON_OFFICER',
      'GATE_GUARD',
      'SUPERINTENDENT',
      'IT_SUPPORT',
    ];

    if (!allowedRoles.includes(dto.roleName)) {
      throw new BadRequestException('Invalid staff role');
    }

    const role = await this.prisma.role.findUnique({
      where: { name: dto.roleName },
    });

    if (!role) {
      throw new NotFoundException('Role not found');
    }

    newRoleName = role.name;
    data.role = { connect: { id: role.id } };
  }

  if (dto.prisonId !== undefined) {
    const prison = await this.prisma.prison.findUnique({
      where: { id: dto.prisonId },
    });

    if (!prison || !prison.isActive) {
      throw new BadRequestException(
        'Prison not found or inactive',
      );
    }

    newPrisonId = prison.id;
    data.prison = { connect: { id: prison.id } };
  }

  // Check whether the staff member has active gate-duty assignments.
  const activeAssignments =
    await this.prisma.gateDutyAssignment.count({
      where: {
        staffId: id,
        isActive: true,
      },
    });

  // Do not change a guard's role while active assignments exist.
  if (
    staff.role.name === 'GATE_GUARD' &&
    newRoleName !== 'GATE_GUARD' &&
    activeAssignments > 0
  ) {
    throw new BadRequestException(
      'Cancel the staff member active gate-duty assignments before changing their role',
    );
  }

  // Do not move a guard to another prison while active assignments exist.
  if (
    staff.role.name === 'GATE_GUARD' &&
    newPrisonId !== staff.prisonId &&
    activeAssignments > 0
  ) {
    throw new BadRequestException(
      'Cancel the staff member active gate-duty assignments before changing their prison',
    );
  }

  try {
    return await this.prisma.user.update({
      where: { id },
      data,
      select: {
        id: true,
        fullName: true,
        email: true,
        phoneNumber: true,
        isActive: true,
        role: { select: { name: true } },
        prison: { select: { name: true } },
      },
    });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictException(
        'Email or phone number is already registered',
      );
    }

    throw error;
  }
}

async deactivateStaff(id: string, requesterId: string) {
  if (id === requesterId) {
    throw new BadRequestException(
      'You cannot deactivate your own account',
    );
  }

  return this.prisma.$transaction(async (tx) => {
    const staff = await tx.user.findUnique({
      where: { id },
      include: { role: true },
    });

    if (!staff || staff.role.name === 'VISITOR') {
      throw new NotFoundException('Staff account not found');
    }

    if (!staff.isActive) {
      throw new BadRequestException(
        'Staff account is already inactive',
      );
    }

    // Cancel active gate-duty assignments for this staff member.
    const assignments =
      await tx.gateDutyAssignment.findMany({
        where: {
          staffId: id,
          isActive: true,
        },
      });

    for (const assignment of assignments) {
      await tx.gateDutyAssignment.update({
        where: { id: assignment.id },
        data: { isActive: false },
      });

      await tx.auditLog.create({
        data: {
          userId: requesterId,
          action: 'GATE_DUTY_CANCELLED',
          entity: 'GateDutyAssignment',
          entityId: assignment.id,
          details: JSON.stringify({
            staffId: assignment.staffId,
            prisonId: assignment.prisonId,
            dutyDate: assignment.dutyDate.toISOString(),
            shift: assignment.shift,
            reason: 'Staff account deactivated',
          }),
        },
      });
    }

    // Deactivate the staff account.
    const updatedStaff = await tx.user.update({
      where: { id },
      data: { isActive: false },
      select: {
        id: true,
        fullName: true,
        isActive: true,
      },
    });

    return {
      message: 'Staff account deactivated successfully',
      staff: updatedStaff,
      cancelledAssignments: assignments.length,
    };
  });
}

async reactivateStaff(id: string) {
  const staff = await this.prisma.user.findUnique({
    where: { id },
    include: {
      role: true,
      prison: true,
    },
  });

  if (!staff || staff.role.name === 'VISITOR') {
    throw new NotFoundException('Staff account not found');
  }

  if (staff.isActive) {
    throw new BadRequestException('Staff account is already active');
  }

  if (!staff.prison || !staff.prison.isActive) {
    throw new BadRequestException(
      'Staff member must be assigned to an active prison before reactivation',
    );
  }

  return this.prisma.user.update({
    where: { id },
    data: { isActive: true },
    select: {
      id: true,
      fullName: true,
      isActive: true,
    },
  });
}
}
