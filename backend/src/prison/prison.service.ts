import {
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import { PrismaService } from '../prisma/prisma.service';
import { CreatePrisonDto } from './dto/create-prison.dto';
import { UpdatePrisonDto } from './dto/update-prison.dto';

@Injectable()
export class PrisonService {
  constructor(private readonly prisma: PrismaService) {}

  // CREATE PRISON
  async create(createPrisonDto: CreatePrisonDto) {
    return this.prisma.prison.create({
      data: {
        name: createPrisonDto.name,
        location: createPrisonDto.location,
      },
    });
  }

  // GET ALL ACTIVE PRISONS
  async findAll() {
    return this.prisma.prison.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    });
  }

  // GET ONE ACTIVE PRISON
  async findOne(id: string) {
    const prison = await this.prisma.prison.findFirst({
      where: {
        id,
        isActive: true,
      },
    });

    if (!prison) {
      throw new NotFoundException('Prison not found');
    }

    return prison;
  }

  // UPDATE PRISON
  async update(id: string, updatePrisonDto: UpdatePrisonDto) {
    await this.findOne(id);

    return this.prisma.prison.update({
      where: { id },
      data: updatePrisonDto,
    });
  }

  // DEACTIVATE PRISON
  async deactivate(id: string) {
    await this.findOne(id);

    return this.prisma.prison.update({
      where: { id },
      data: { isActive: false },
    });
  }

  // REACTIVATE PRISON
  async reactivate(id: string) {
    const prison = await this.prisma.prison.findUnique({
      where: { id },
    });

    if (!prison) {
      throw new NotFoundException('Prison not found');
    }

    return this.prisma.prison.update({
      where: { id },
      data: { isActive: true },
    });
  }
}