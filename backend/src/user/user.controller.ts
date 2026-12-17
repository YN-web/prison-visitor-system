import {
  Body,
  Controller,
  Post,
  Get,
  Patch,
  Param,
  Request,
  UseGuards,
} from '@nestjs/common';

import { UserService } from './user.service';
import { CreateStaffDto } from './dto/create-staff.dto';
import { UpdateStaffDto } from './dto/update-staff.dto';

import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';

@Controller('user')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Post('staff')
  createStaff(@Body() createStaffDto: CreateStaffDto) {
    return this.userService.createStaff(createStaffDto);
  }

  @Get()
  findAllStaff() {
    return this.userService.findAllStaff();
  }

  @Patch(':id')
  updateStaff(
    @Param('id') id: string,
    @Body() updateStaffDto: UpdateStaffDto,
  ) {
    return this.userService.updateStaff(id, updateStaffDto);
  }

  @Patch(':id/deactivate')
  deactivateStaff(
    @Param('id') id: string,
    @Request() req: { user: { userId: string } },
  ) {
    return this.userService.deactivateStaff(
      id,
      req.user.userId,
    );
  }

  @Patch(':id/reactivate')
  reactivateStaff(@Param('id') id: string) {
    return this.userService.reactivateStaff(id);
  }
}