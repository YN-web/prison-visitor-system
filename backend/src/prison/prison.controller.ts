import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';

import { PrisonService } from './prison.service';
import { CreatePrisonDto } from './dto/create-prison.dto';
import { UpdatePrisonDto } from './dto/update-prison.dto';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';

@Controller('prison')
export class PrisonController {
  constructor(
    private readonly prisonService: PrisonService,
  ) {}

  // CREATE PRISON - ADMIN ONLY
  @Post()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  create(@Body() createPrisonDto: CreatePrisonDto) {
    return this.prisonService.create(createPrisonDto);
  }

  // GET ALL ACTIVE PRISONS
  @Get()
  findAll() {
    return this.prisonService.findAll();
  }

  // GET ONE ACTIVE PRISON
  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.prisonService.findOne(id);
  }

  // UPDATE PRISON - ADMIN ONLY
  @Patch(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  update(
    @Param('id') id: string,
    @Body() updatePrisonDto: UpdatePrisonDto,
  ) {
    return this.prisonService.update(id, updatePrisonDto);
  }

  // DEACTIVATE PRISON - ADMIN ONLY
  @Patch(':id/deactivate')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  deactivate(@Param('id') id: string) {
    return this.prisonService.deactivate(id);
  }

  // REACTIVATE PRISON - ADMIN ONLY
  @Patch(':id/reactivate')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  reactivate(@Param('id') id: string) {
    return this.prisonService.reactivate(id);
  }
}