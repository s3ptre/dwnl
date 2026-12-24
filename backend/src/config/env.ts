import dotenv from 'dotenv';
import path from 'path';
import { z } from 'zod';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  TMP_DIR: z.string().default(path.resolve(process.cwd(), 'tmp')),
  MAX_DOWNLOAD_SIZE_MB: z.coerce.number().positive().default(2048),
  REQUEST_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),
  DOWNLOAD_TIMEOUT_MS: z.coerce.number().int().positive().default(180000),
  TEMP_FILE_TTL_MS: z.coerce.number().int().positive().default(900000),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(30),
  REDIS_URL: z.string().optional(),
  FFMPEG_PATH: z.string().optional(),

  // YouTube authorized configuration
  YOUTUBE_ENABLED: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  YOUTUBE_API_KEY: z.string().optional(),
  YOUTUBE_PO_TOKEN: z.string().optional(),
  YOUTUBE_VISITOR_DATA: z.string().optional(),
  YOUTUBE_PROVIDER_API_URL: z.string().optional(),
  YOUTUBE_PROVIDER_API_KEY: z.string().optional(),

  // TikTok authorized configuration
  TIKTOK_ENABLED: z
    .string()
    .optional()
    .transform((v) => v !== 'false'),
  TIKTOK_PROVIDER_API_URL: z.string().optional(),
  TIKTOK_PROVIDER_API_KEY: z.string().optional(),

  // Optional future platforms (disabled unless authorized credentials are configured)
  INSTAGRAM_ACCESS_TOKEN: z.string().optional(),
  FACEBOOK_ACCESS_TOKEN: z.string().optional(),
  TWITTER_BEARER_TOKEN: z.string().optional(),
  REDDIT_CLIENT_ID: z.string().optional(),
  REDDIT_CLIENT_SECRET: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
