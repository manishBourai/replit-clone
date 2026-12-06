# Replit Clode

A full-stack Replit-style code workspace with a TypeScript backend and React + Vite frontend.

## Project Structure

- `backend/` - Express + TypeScript backend, including sockets, Docker integration, and MinIO object storage utilities.
- `frontend/` - React + Vite frontend with TypeScript, Tailwind-compatible tooling, and socket.io client support.

## Backend

### Stack

- Node.js + Express
- TypeScript
- Socket.io
- MinIO
- Dockerode
- node-pty
- dotenv

### Run

1. Install dependencies:
   ```bash
   cd backend
   pnpm install
   ```

2. Create a `.env` file in `backend/` with your MinIO connection settings:
   ```env
   MINIO_ENDPOINT=localhost
   MINIO_PORT=9000
   MINIO_USE_SSL=false
   MINIO_ACCESS_KEY=your-access-key
   MINIO_SECRET_KEY=your-secret-key
   MINIO_BUCKET=bourai-bucket
   ```
   The configured bucket must already exist in MinIO.

3. Start the backend:
   ```bash
   pnpm dev
   ```

4. The backend listens on:
   - `http://localhost:3000`

### Logging

The backend writes logs to stdout and to rotating JSON files in `backend/logs/` (Pino names the active file `app.1.log`, then increments the number on rotation). Each file rotates at 10 MB; up to 7 files total are retained across restarts. Development stdout uses readable, colorized output; the file remains JSON. Set `NODE_ENV=production` for JSON on stdout too. `LOG_LEVEL` optionally sets the minimum level (`trace`, `debug`, `info`, `warn`, `error`, or `fatal`); it defaults to `debug` in development and `info` in production.

HTTP responses include an `X-Request-ID` header. Valid incoming `X-Request-ID` values are preserved; otherwise the backend generates one. Error responses include the request ID and do not expose internal exception details. Logs omit request bodies, query strings, and terminal input/output, and redact common credential fields.

## Frontend

### Stack

- React
- Vite
- TypeScript
- Axios
- Socket.io client
- Tailwind-compatible configuration

### Run

1. Install dependencies:
   ```bash
   cd frontend
   pnpm install
   ```

2. Start the frontend:
   ```bash
   pnpm dev
   ```

3. The frontend runs on Vite's default port, usually:
   - `http://localhost:5173`

## Build

### Frontend

```bash
cd frontend
pnpm build
```

### Backend

The backend `dev` script compiles TypeScript and then starts the server:

```bash
cd backend
pnpm dev
```

## Notes

- The backend reads and writes project files in the configured MinIO bucket (`bourai-bucket` by default).
- CORS is enabled in the backend, allowing the frontend to communicate with the API during development.

## Useful Commands

- `cd backend && pnpm dev` - compile and run backend
- `cd frontend && pnpm dev` - run frontend development server
- `cd frontend && pnpm build` - build frontend for production
- `cd frontend && pnpm lint` - run ESLint on frontend sources
