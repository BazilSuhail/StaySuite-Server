# StaySuite Server

Backend API for the StaySuite property rental platform. Built with NestJS, MongoDB (Mongoose), JWT authentication, Socket.IO for real-time updates, and Multer for listing image uploads.

## Setup

Requirements: [Bun](https://bun.sh) and a running MongoDB instance.

```bash
bun install
```

Copy `.env.example` to `.env` in the project root and fill in the values. The variables are listed below.

## Scripts

| Command | Purpose |
| --- | --- |
| `bun run start:dev` | Run in watch mode (development) |
| `bun run build` | Compile to `dist/` |
| `bun run start:prod` | Run the compiled build from `dist/main.js` |
| `bun run test` | Run unit tests (Jest) |
| `bun run test:e2e` | Run end-to-end tests (Jest with `test/jest-e2e.json`) |

The server listens on `PORT` (default `3001`), e.g. `http://localhost:3001`.

## Environment variables

| Name | Required | Description |
| --- | --- | --- |
| `MONGODB_URI` | Yes | MongoDB connection string |
| `JWT_SECRET` | Yes | Secret used to sign and verify JWTs. The server refuses to start if it is missing or empty |
| `PORT` | No | HTTP port. Defaults to `3001` |
| `FRONTEND_URL` | No | Allowed CORS and socket origin |
| `LOCAL_FRONTEND_URL` | No | Second allowed CORS and socket origin, e.g. for local development |
| `SERVER_URL` | No | Public base URL used to build listing image URLs |
| `LOGIN_MAX_ATTEMPTS` | No | Failed login attempts allowed per window. Defaults to `5` |
| `LOGIN_WINDOW_MS` | No | Login attempt window in milliseconds. Defaults to `900000` (15 minutes) |

If neither `FRONTEND_URL` nor `LOCAL_FRONTEND_URL` is set, CORS allows `http://localhost:5173`.

## Project layout

- `src/main.ts` - bootstrap: loads env, validates config, enables CORS and starts the server
- `src/app.module.ts` - root module wiring feature modules, Mongo and static file serving
- `src/config/` - env validation and allowed-origin helpers
- `src/modules/` - feature modules (auth, profile, listings, bookings, realtime)
- `src/common/` - shared guards and upload configuration
- `listing_images/` - uploaded listing images (created at startup, git-ignored)
- `test/` - end-to-end tests

Uploaded images are served from `/listing-images/`.
