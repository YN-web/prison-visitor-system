
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Request,
  UseGuards,
  ParseUUIDPipe,
} from '@nestjs/common';

import { GateDutyService } from './gate-duty.service';
import { GateOperationsService } from './gate-operations.service';
import { GateOperationDto } from './gate-operation.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';

@Controller('gate-operations')
@UseGuards(JwtAuthGuard, RolesGuard)
export class GateOperationsController {
  constructor(
    private readonly gateDutyService: GateDutyService,
    private readonly gateOperationsService: GateOperationsService,
  ) {}

  @Get('access')
  @Roles('GATE_GUARD')
  async checkAccess(
    @Query('prisonId', ParseUUIDPipe) prisonId: string,
    @Request() req: { user: { userId: string } },
  ) {
    const assignment =
      await this.gateDutyService.verifyActiveGateDuty(
        req.user.userId,
        prisonId,
      );

    return {
      message: 'Gate duty access verified',
      assignment,
    };
  }

  @Post('check-in')
  @Roles('GATE_GUARD')
  async checkIn(
    @Body() body: GateOperationDto,
    @Request() req: { user: { userId: string } },
  ) {
    if (!body?.prisonId || !body?.visitId) {
      throw new BadRequestException(
        'Prison ID and visit ID are required',
      );
    }

    return this.gateOperationsService.checkIn(
      req.user.userId,
      body.prisonId,
      body.visitId,
    );
  }

  @Post('check-out')
  @Roles('GATE_GUARD')
  async checkOut(
    @Body() body: GateOperationDto,
    @Request() req: { user: { userId: string } },
  ) {
    if (!body?.prisonId || !body?.visitId) {
      throw new BadRequestException(
        'Prison ID and visit ID are required',
      );
    }

    return this.gateOperationsService.checkOut(
      req.user.userId,
      body.prisonId,
      body.visitId,
    );
  }

  @Get('visitor/:visitorNumber')
  @Roles('GATE_GUARD', 'PRISON_OFFICER', 'SUPERINTENDENT')
  async findVisitor(
    @Param('visitorNumber') visitorNumber: string,
    @Query('prisonId', ParseUUIDPipe) prisonId: string,
    @Request() req: { user: { userId: string } },
  ) {
    return this.gateOperationsService.findVisitorByNumber(
      req.user.userId,
      prisonId,
      visitorNumber,
    );
  }

  @Get('today-visitors')
  @Roles(
    'GATE_GUARD',
    'PRISON_OFFICER',
    'SUPERINTENDENT',
  )
  async getTodayExpectedVisitors(
    @Query('prisonId', ParseUUIDPipe) prisonId: string,
    @Request() req: { user: { userId: string } },
  ) {
    return this.gateOperationsService.getTodayExpectedVisitors(
      req.user.userId,
      prisonId,
    );
  }

  @Get('tomorrow-visitors')
  @Roles('PRISON_OFFICER', 'SUPERINTENDENT')
  async getTomorrowExpectedVisitors(
    @Query('prisonId', ParseUUIDPipe) prisonId: string,
    @Request() req: { user: { userId: string } },
  ) {
    return this.gateOperationsService.getTomorrowExpectedVisitors(
      req.user.userId,
      prisonId,
    );
  }

@Get('daily-activity')
@Roles(
  'GATE_GUARD',
  'PRISON_OFFICER',
  'SUPERINTENDENT',
)

@Get('daily-activity')
@Roles(
  'GATE_GUARD',
  'PRISON_OFFICER',
  'SUPERINTENDENT',
)
async getDailyGateActivity(
  @Request() req: {
    user: {
      userId: string;
    };
  },
  @Query('prisonId', ParseUUIDPipe) prisonId: string,
  @Query('date') date?: string,
) {
  return this.gateOperationsService.getDailyGateActivity(
    req.user.userId,
    prisonId,
    date,
  );
}


  
}
