import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';

import { VisitSlotsService } from './visit-slots.service';
import { CreateVisitSlotDto } from './dto/create-visit-slot.dto';
import { UpdateVisitSlotDto } from './dto/update-visit-slot.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';

@Controller('visit-slots')
export class VisitSlotsController {
  constructor(
    private readonly visitSlotsService: VisitSlotsService,
  ) {}

  // Public: list active slots for a prison and optional date.
  @Get()
  findAll(
    @Query('prisonId') prisonId: string,
    @Query('date') date?: string,
  ) {
    return this.visitSlotsService.findAll(prisonId, date);
  }

  // Public: get one active slot.
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.visitSlotsService.findOne(id);
  }

  // Staff: create a slot.
  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPERINTENDENT', 'PRISON_OFFICER')
  create(
    @Body() dto: CreateVisitSlotDto,
    @Request() request: any,
  ) {
    return this.visitSlotsService.create(
      dto,
      request.user.userId,
    );
  }

  // Staff: update a slot.
  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPERINTENDENT', 'PRISON_OFFICER')
  update(
    @Param('id') id: string,
    @Body() dto: UpdateVisitSlotDto,
    @Request() request: any,
  ) {
    return this.visitSlotsService.update(
      id,
      dto,
      request.user.userId,
    );
  }

  // Staff: deactivate a slot.
  @Patch(':id/deactivate')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN', 'SUPERINTENDENT', 'PRISON_OFFICER')
  deactivate(
    @Param('id') id: string,
    @Request() request: any,
  ) {
    return this.visitSlotsService.deactivate(
      id,
      request.user.userId,
    );
  }
}