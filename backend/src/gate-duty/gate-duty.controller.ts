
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

import { GateDutyService } from './gate-duty.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CreateGateDutyDto } from './create-gate-duty.dto';

@Controller('gate-duty')
@UseGuards(JwtAuthGuard, RolesGuard)
export class GateDutyController {
  constructor(
    private readonly gateDutyService: GateDutyService,
  ) {}

  @Post()
  @Roles('ADMIN', 'SUPERINTENDENT')
  createAssignment(
    @Body() body: CreateGateDutyDto,
    @Request() req: { user: { userId: string } },
  ) {
    return this.gateDutyService.createAssignment({
      ...body,
      assignedById: req.user.userId,
    });
  }

  @Get()
  @Roles('ADMIN', 'SUPERINTENDENT')
  findAll() {
    return this.gateDutyService.findAll();
  }

  @Patch(':id/cancel')
  @Roles('ADMIN', 'SUPERINTENDENT')
  cancelAssignment(
    @Param('id') id: string,
    @Request() req: { user: { userId: string } },
  ) {
    return this.gateDutyService.cancelAssignment(
      id,
      req.user.userId,
    );
  }

  // GATE DUTY REPORT
  @Get('reports')
  @Roles('ADMIN', 'PRISON_OFFICER')
  getGateDutyReport(
    @Request() req: { user: { userId: string } },
    @Query('prisonId') prisonId?: string,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.gateDutyService.getGateDutyReport(
      req.user.userId,
      prisonId,
      startDate,
      endDate,
    );
  }
}
