# Universal Video Downloader (MediaVault)

A production-ready, modular Universal Video Downloader built with **Next.js (TypeScript + Tailwind CSS)** and an independent **Node.js / Express (TypeScript)** backend.

**Strict Quality & Architecture Policy:**
- **No `yt-dlp`** anywhere in the codebase.
- **Zero unnecessary re-encoding:** Original media streams are served directly or combined via FFmpeg `-c copy` stream-copy muxing.
- **Quality verification:** `ffprobe`-based inspection (`quality-verifier.ts`) verifies resolution, codecs, frame rate, bitrate, and container format.
- **Authorized access only:** Respects platform terms, never bypasses DRM/private/auth restrictions, and never fabricates download URLs.

---

## Architecture

```text
mediadownlaoder/
├── backend/
│   ├── src/
│   │   ├── config/          # Zod-validated environment configuration
│   │   ├── controllers/     # REST API controllers
│   │   ├── core/            # platform-detector, url-validator (SSRF), provider-registry,
│   │   │                    # metadata-manager, download-manager, quality-verifier
│   │   ├── middleware/      # helmet, CORS, rate-limiter, zod validation, error handler
│   │   ├── providers/       # Modular adapters: youtube, tiktok, instagram, facebook, twitter, reddit
│   │   ├── routes/          # /api/video/*, /api/platforms, /api/health
│   │   ├── types/           # Shared TypeScript interfaces
│   │   ├── utils/           # Redacted structured logger, AppError
│   │   └── server.ts        # Express server entry point
│   └── tests/               # Vitest unit, API, and FFmpeg quality tests
├── frontend/
│   └── src/                 # Next.js 15 App Router UI with dark/light mode
├── nginx/
│   └── nginx.conf           # Reverse proxy with streaming support
└── docker-compose.yml       # Full stack (Redis, Backend, Frontend, Nginx)
```

---

## Local Development

### Prerequisites
- **Node.js** 20+ (tested on Node 22 / 26)
- **FFmpeg** (available in `PATH` or configured via `FFMPEG_PATH`)

### 1. Configure Environment
```bash
cp .env.example .env
cp .env.example backend/.env
```

### 2. Start the Backend
```bash
cd backend
npm install
npm run dev
```
Backend runs at `http://localhost:4000`.

### 3. Start the Frontend
```bash
cd frontend
npm install
npm run dev
```
Frontend runs at `http://localhost:3000`.

### 4. Run Automated Tests
```bash
cd backend
npm test
```

---

## API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/video/analyze` | Validates URL, detects platform, and returns metadata + genuine available formats |
| `POST` | `/api/video/download` | Streams the requested video/audio file with `Content-Disposition` and cleanup |
| `GET` | `/api/video/status/:jobId` | Returns processing/completion status for a download job |
| `GET` | `/api/platforms` | Lists supported platforms and whether their credentials/providers are configured |
| `GET` | `/api/health` | Returns service health, uptime, FFmpeg availability, and Redis status |

---

## Platform Credentials

- **YouTube:** Enabled out of the box for public non-DRM videos via native Node.js extraction and YouTube oEmbed. Optionally set `YOUTUBE_API_KEY`.
- **TikTok:** Public metadata works out of the box via TikTok oEmbed. To enable authorized TikTok media stream downloads, set `TIKTOK_PROVIDER_API_URL` (and `TIKTOK_PROVIDER_API_KEY` if required).
- **Instagram / Facebook / X / Reddit:** Modular adapters are ready; configure `INSTAGRAM_ACCESS_TOKEN`, `FACEBOOK_ACCESS_TOKEN`, `TWITTER_BEARER_TOKEN`, or `REDDIT_CLIENT_ID` + `REDDIT_CLIENT_SECRET` in `.env` to activate.

---

## Production Deployment (Docker & Linux VPS)

1. Provision a Linux VPS (Ubuntu 22.04/24.04) with Docker and Docker Compose installed.
2. Clone the repository and create `.env` from `.env.example`, setting `CORS_ORIGIN` and `NEXT_PUBLIC_API_URL` to your domain (e.g. `https://yourdomain.com`).
3. Launch the stack:
   ```bash
   docker compose up -d --build
   ```
4. Verify health:
   ```bash
   curl http://localhost/api/health
   ```
5. Put TLS (Let's Encrypt / Certbot or Cloudflare) in front of Nginx port 80/443.
