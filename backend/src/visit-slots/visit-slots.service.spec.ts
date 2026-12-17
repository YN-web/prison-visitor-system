import { Test, TestingModule } from '@nestjs/testing';
import { VisitSlotsService } from './visit-slots.service';

describe('VisitSlotsService', () => {
  let service: VisitSlotsService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [VisitSlotsService],
    }).compile();

    service = module.get<VisitSlotsService>(VisitSlotsService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
