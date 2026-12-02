import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Query,
  Request,
  UseGuards,
} from '@nestjs/common';
import { InmateService } from './inmate.service';
import { CreateInmateDto } from './dto/create-inmate.dto';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';

@Controller('inmate')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(
  'PRISON_OFFICER',
  'SUPERINTENDENT',
  'ADMIN',
)
export class InmateController {
  constructor(
    private readonly inmateService: InmateService,
  ) {}

  @Post()
  create(
    @Body() createInmateDto: CreateInmateDto,
    @Request() request: any,
  ) {
    return this.inmateService.create(
      createInmateDto,
      request.user.userId,
    );
  }

  @Get()
  findAll(@Request() request: any) {
    return this.inmateService.findAll(
      request.user.userId,
    );
  }

  @Get('search')
  search(
    @Query('q') query: string,
    @Request() request: any,
  ) {
    return this.inmateService.search(
      query,
      request.user.userId,
    );
  }

  @Get(':id')
  findOne(
    @Param('id') id: string,
    @Request() request: any,
  ) {
    return this.inmateService.findOne(
      id,
      request.user.userId,
    );
  }
}