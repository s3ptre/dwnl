import { Router } from 'express';
import { healthCheckController, listPlatformsController } from '../controllers/health.controller.js';

export const systemRouter = Router();

systemRouter.get('/health', healthCheckController);
systemRouter.get('/platforms', listPlatformsController);
