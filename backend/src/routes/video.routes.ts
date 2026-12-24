import { Router } from 'express';
import { z } from 'zod';
import {
  analyzeVideoController,
  downloadVideoController,
  getJobStatusController,
} from '../controllers/video.controller.js';
import { validateBody } from '../middleware/validate.js';

const analyzeSchema = z.object({
  url: z.string().min(1, 'URL is required').max(2048),
});

const downloadSchema = z
  .object({
    url: z.string().min(1).max(2048).optional(),
    videoId: z.string().min(1).max(128).optional(),
    format: z.enum(['mp4', 'webm', 'mp3', 'm4a']).optional(),
    quality: z.string().max(32).optional(),
    formatId: z.string().max(64).optional(),
  })
  .refine((data) => Boolean(data.url || data.videoId), {
    message: 'Either url or videoId must be provided.',
  });

export const videoRouter = Router();

videoRouter.post('/analyze', validateBody(analyzeSchema), analyzeVideoController);
videoRouter.post('/download', validateBody(downloadSchema), downloadVideoController);
videoRouter.get('/status/:jobId', getJobStatusController);
