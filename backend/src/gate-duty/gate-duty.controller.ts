
import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Request,
  UseGuards,
} from '@nestjs/common';
import { GateDutyService } from './gate-duty.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { $Enums } from '@prisma/client';
import { CreateGateDutyDto } from './create-gate-duty.dto';

@Controller('gate-duty')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class GateDutyController {
  constructor(
    private readonly gateDutyService: GateDutyService,
  ) {}

@Post()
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
  findAll() {
    return this.gateDutyService.findAll();
  }

  @Patch(':id/cancel')
  cancelAssignment(@Param('id') id: string) {
    return this.gateDutyService.cancelAssignment(id);
  }
}
