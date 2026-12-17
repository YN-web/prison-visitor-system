import { Test, TestingModule } from '@nestjs/testing';
import { VisitSlotsController } from './visit-slots.controller';

describe('VisitSlotsController', () => {
  let controller: VisitSlotsController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [VisitSlotsController],
    }).compile();

    controller = module.get<VisitSlotsController>(VisitSlotsController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
