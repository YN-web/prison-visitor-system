import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateStaffDto } from './dto/create-staff.dto';
import * as bcrypt from 'bcrypt';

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
    const passwordHash = await bcrypt.hash(password, 10);

    // Create the staff account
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
      include: {
        role: true,
        prison: true,
      },
    });

    // Return safe information only
    return {
      message: 'Staff account created successfully',
      staff: {
        id: staff.id,
        fullName: staff.fullName,
        nationalId: staff.nationalId,
        phoneNumber: staff.phoneNumber,
        email: staff.email,
        role: staff.role.name,
        prison: staff.prison?.name,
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
}