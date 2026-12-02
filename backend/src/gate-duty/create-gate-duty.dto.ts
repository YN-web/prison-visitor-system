import {
  IsDateString,
  IsEnum,
  IsUUID,
} from 'class-validator';
import { $Enums } from '@prisma/client';

export class CreateGateDutyDto {
  @IsUUID()
  staffId: string;

  @IsUUID()
  prisonId: string;

  @IsDateString()
  dutyDate: string;

  @IsEnum($Enums.GateShift)
  shift: $Enums.GateShift;
}