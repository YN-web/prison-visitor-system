import { IsUUID } from 'class-validator';

export class GateOperationDto {
  @IsUUID()
  prisonId: string;

  @IsUUID()
  visitId: string;
}