# 🚨 ETCS — Emergency Traffic Control System

![Node.js](https://img.shields.io/badge/Node.js-20-339933?logo=node.js&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=black)
![Python](https://img.shields.io/badge/Python-3.10-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-YOLOv8-009688?logo=fastapi&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-7-47A248?logo=mongodb&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-yellow)

A production-grade smart-city platform that creates **green corridors** for emergency vehicles in real time using GPS tracking, dynamic signal control, and AI-powered vehicle detection.

When an ambulance, fire truck, or police vehicle is dispatched, ETCS computes its route, pre-greens traffic signals ahead of it, tracks it live over Socket.IO, detects corridor conflicts between multiple vehicles, and reroutes around congestion — all visible on a live command-room dashboard.

## Table of Contents

- [Architecture](#architecture)
- [Key Features](#key-features)
- [Quick Start — Docker](#quick-start--docker-recommended)
- [Manual Setup](#manual-setup-local-development)
- [Environment Variables](#environment-variables)
- [Google Maps API Keys](#google-maps-api-keys)
- [How It Works](#how-it-works)
- [API Reference](#api-reference)
- [Socket.IO Events](#socketio-events)
- [Project Structure](#project-structure)
- [Security Notes](#security-notes)
- [License](#license)

---

## Architecture

```
etcs-platform/
├── server/           Node.js 20 + TypeScript  — API, Socket.IO, Decision Engine  :4000
├── client/           React 18                 — Command-room dashboard           :3000
├── operator-portal/  React 18                 — Secure operator wizard UI        :3001
└── yolo-service/     Python 3.10 + FastAPI    — YOLOv8 vehicle detection         :8001
```

**Infrastructure:** MongoDB 7 · Redis 7 · Socket.IO · Google Maps APIs

```
                        ┌──────────────────┐
                        │  Operator Portal │ :3001
                        └────────┬─────────┘
                                 │ REST + Socket.IO
┌──────────────┐        ┌────────▼─────────┐        ┌───────────────┐
│   Dashboard  │◄──────►│    API Server    │◄──────►│  YOLO Service │ :8001
│    (:3000)   │  WS    │     (:4000)      │  HTTP  │   (YOLOv8)    │
└──────────────┘        └────────┬─────────┘        └───────────────┘
                                 │
                    ┌────────────┼────────────┐
                    ▼            ▼            ▼
               ┌─────────┐  ┌────────┐  ┌───────────┐
               │ MongoDB │  │ Redis  │  │ Google    │
               │   :7    │  │  :7    │  │ Maps APIs │
               └─────────┘  └────────┘  └───────────┘
```

---

## Key Features

- 🟢 **Green Corridors** — traffic signals pre-greened ahead of emergency vehicles, restored as they pass
- 📍 **Real-time GPS tracking** — staleness/confidence gating, road snapping, deviation scoring
- 🔀 **Smart rerouting** — 8-trigger policy engine reroutes around congestion using live traffic
- ⚔️ **Conflict resolution** — multi-vehicle corridor conflicts resolved by priority (ambulance > fire > police)
- 🎥 **AI vehicle detection** — YOLOv8 sidecar detects emergency vehicles from images/video/live feeds
- 📊 **Live dashboards** — command-room analytics view + secure operator wizard, both real-time via Socket.IO
- 🧪 **Built-in simulation** — GPS route playback with adjustable speed and congestion injection
- 🔐 **Hardened auth** — JWT with rotating refresh tokens, RBAC, rate limiting, immutable audit trail

---

## Quick Start — Docker (recommended)

### Prerequisites
- Docker ≥ 24 and Docker Compose ≥ 2.20
- A Google Maps API key (Maps JS, Directions, Roads, Geocoding, Distance Matrix)

### 1 — Configure environment
```bash
cp server/.env.example .env
```
Open `.env` and fill in at minimum:
```
JWT_SECRET=<any 32+ char random string>
JWT_REFRESH_SECRET=<different 32+ char random string>
GOOGLE_MAPS_API_KEY=<your server-side key>
VITE_GOOGLE_MAPS_KEY=<your frontend key — can be the same>
CLOUD_STORAGE_BUCKET=<your S3 bucket name>
CLOUD_ACCESS_KEY=<AWS access key>
CLOUD_SECRET_KEY=<AWS secret key>
CLOUD_PUBLIC_BASE_URL=https://your-bucket.s3.amazonaws.com
```

### 2 — Start all services
```bash
docker-compose up -d
```
Starts MongoDB, Redis, API server, client dashboard, operator portal, and YOLO service.

### 3 — Seed the database
```bash
# Wait ~10s for server to be healthy, then:
docker-compose exec server node dist/db/seed.js
# Or run locally from server/: npm run seed
```

### 4 — Access

| Service | URL | Notes |
|---|---|---|
| Command Dashboard | http://localhost:3000 | Read-only analytics view |
| Operator Portal | http://localhost:3001 | Requires login |
| Backend API | http://localhost:4000/api/health | Health check |
| YOLO Service | http://localhost:8001/health | Optional |

### Default credentials (created by seed)

| Email | Password | Role |
|---|---|---|
| admin@etcs.local | Admin1234! | Admin — full access |
| operator@etcs.local | Operator1234! | Operator — portal access |
| analytics@etcs.local | Analytics1234! | Analytics — read-only |

---

## Manual Setup (local development)

### Prerequisites
- Node.js 20+, Python 3.10+
- MongoDB 7 on localhost:27017
- Redis 7 on localhost:6379

### Step 1 — Backend server
```bash
cd server
cp .env.example .env          # edit with your values
npm install
npm run dev                    # hot-reload on :4000
```

### Step 2 — Seed database (first time only)
```bash
# from server/ directory
npm run seed
```

### Step 3 — Main dashboard
```bash
cd client
cp .env.example .env
# Set VITE_API_URL, VITE_SOCKET_URL, VITE_GOOGLE_MAPS_KEY
npm install
npm run dev                    # :3000
```

### Step 4 — Operator portal
```bash
cd operator-portal
cp .env.example .env
npm install
npm run dev                    # :3001
```

### Step 5 — YOLO service (optional)
```bash
cd yolo-service
cp .env.example .env
python3 -m venv venv
source venv/bin/activate       # Windows: venv\Scripts\activate
pip install -r requirements.txt

# Download base weights on first run (~140 MB)
python -c "from ultralytics import YOLO; YOLO('yolov8x.pt')"

uvicorn app.main:app --host 0.0.0.0 --port 8001 --reload
```

---

## Environment Variables

### server/.env

| Variable | Required | Default | Description |
|---|---|---|---|
| `MONGO_URI` | ✅ | — | MongoDB connection string |
| `REDIS_URL` | ✅ | redis://localhost:6379 | Redis URL |
| `JWT_SECRET` | ✅ | — | Min 32 chars |
| `JWT_REFRESH_SECRET` | ✅ | — | Min 32 chars |
| `GOOGLE_MAPS_API_KEY` | ✅ | — | Server-side Maps key |
| `CLOUD_STORAGE_BUCKET` | ✅ | — | S3-compatible bucket |
| `CLOUD_ACCESS_KEY` | ✅ | — | Storage access key |
| `CLOUD_SECRET_KEY` | ✅ | — | Storage secret key |
| `CLOUD_PUBLIC_BASE_URL` | ✅ | — | Public base URL for uploads |
| `CORS_ALLOWED_ORIGINS` | ❌ | http://localhost:3000 | Comma-separated origins |
| `SIMULATION_ENABLED` | ❌ | true | Enable GPS simulation |
| `YOLO_ENABLED` | ❌ | true | Enable YOLO sidecar |
| `YOLO_SIDECAR_URL` | ❌ | http://localhost:8001 | YOLO service URL |
| `LOG_LEVEL` | ❌ | debug | error/warn/info/debug |

### client/.env and operator-portal/.env

| Variable | Required | Description |
|---|---|---|
| `VITE_API_URL` | ✅ | Backend base URL |
| `VITE_SOCKET_URL` | ✅ | Socket.IO server URL |
| `VITE_GOOGLE_MAPS_KEY` | ✅ | Maps JavaScript API key |
| `VITE_MAP_DEFAULT_LAT` | ❌ | Map center latitude (default: 28.6139) |
| `VITE_MAP_DEFAULT_LNG` | ❌ | Map center longitude (default: 77.2090) |
| `VITE_MAP_DEFAULT_ZOOM` | ❌ | Default zoom level (default: 13) |

---

## Google Maps API Keys

Enable these in [Google Cloud Console](https://console.cloud.google.com):

| API | Used by |
|---|---|
| Maps JavaScript API | Client/portal map rendering |
| Directions API | Route computation |
| Roads API | GPS coordinate snapping |
| Geocoding API | Address → lat/lng resolution |
| Distance Matrix API | ETA calculation |

One key works for all in development. In production, restrict each key by API and HTTP referrer.

---

## How It Works

### Emergency Creation Flow
1. Operator logs in to portal, selects vehicle type + route
2. Preview step calls backend which computes real route via Google Directions
3. On Activate: `EmergencyVehicle` + `Route` records created in MongoDB
4. `CorridorSession` activated — signal plan built for `CORRIDOR_LOOKAHEAD_SIGNALS` junctions ahead
5. Socket events `vehicle:new`, `route:created`, `corridor:activate` broadcast to all clients
6. Both dashboards update in real time

### GPS Decision Engine
Every GPS ping triggers `decisionEngine.processGPSUpdate()`:
1. Staleness + confidence gate (rejects old/low-quality pings)
2. Road snap via Google Roads API
3. Route deviation score computed
4. ETA updated via Google Directions + live traffic
5. Reroute evaluated against policy (8 trigger types)
6. Green corridor advanced — signals pre-greened ahead of vehicle
7. All state changes broadcast via Socket.IO

### Green Corridor
- `CORRIDOR_LOOKAHEAD_SIGNALS` (default: 5) signals are pre-greened ahead of vehicle
- As vehicle passes each junction, the signal is restored to normal cycle
- Conflicting corridors (two vehicles sharing junctions) detected by `conflictService`
- Priority-based resolution: ambulance > fire > police > command

---

## API Reference

### Auth
```
POST /api/auth/login      { email, password }    → { user, accessToken, refreshToken }
POST /api/auth/refresh    { refreshToken }        → { accessToken, refreshToken }
POST /api/auth/register   { name, email, password, role }
GET  /api/auth/me
```

### Emergency
```
POST /api/emergency/create              Create emergency + activate corridor
POST /api/emergency/cancel              Cancel + deactivate
POST /api/emergency/update-destination  Reroute to new destination
GET  /api/emergency/active
GET  /api/emergency/:vehicleId
```

### GPS
```
POST /api/gps/update             Ingest GPS ping (rate-limited)
GET  /api/gps/live               All live positions
GET  /api/gps/vehicle/:id/history
```

### Signals
```
GET  /api/signals
POST /api/signals/manual-override
POST /api/signals/:id/release-override
POST /api/signals/bulk-sync
```

### Corridors
```
GET  /api/corridors
POST /api/corridors/activate
POST /api/corridors/:id/deactivate
POST /api/corridors/:id/approve
```

### Simulation
```
POST  /api/simulation/start
POST  /api/simulation/:id/pause
POST  /api/simulation/:id/resume
POST  /api/simulation/:id/stop
PATCH /api/simulation/:id/speed
POST  /api/simulation/congestion/inject
POST  /api/simulation/congestion/clear
```

### YOLO
```
POST /api/yolo/upload         Multipart: file + optional vehicleId
POST /api/yolo/live/start     { vehicleId }
POST /api/yolo/live/stop      { sessionId }
GET  /api/yolo/detections/:mediaId
```

---

## Socket.IO Events

### Server → Client
| Event | Payload |
|---|---|
| `vehicle:new` | vehicleId, callSign, vehicleType, priority, status, livePosition |
| `vehicle:update` | vehicleId, lat, lng, speed, heading, etaSeconds |
| `vehicle:reroute` | vehicleId, rerouteDecisionId |
| `route:created` | routeId, vehicleId, encodedPolyline, etaSeconds, junctionCount |
| `corridor:activate` | corridorSessionId, vehicleId, signalPlanCount, etaSeconds |
| `corridor:deactivate` | corridorSessionId, vehicleId, reason |
| `signal:update` | signalId, junctionId, currentState, corridorSessionId |
| `alert:new` | alertId, type, severity, title, message, vehicleId |
| `yolo:detection` | mediaId, vehicleId, detections[], modelVersion |
| `conflict:detected` | conflictId, vehicleIds[], sharedJunctionIds[] |
| `health:gps_stale` | vehicleId, freshnessMs, isGPSLost |
| `system:health` | uptime, activeSessions, activeCorridors |

### Client → Server
| Event | Payload |
|---|---|
| `subscribe:city` | (none) — subscribe to all events |
| `subscribe:vehicle` | vehicleId |
| `operator:approve_reroute` | decisionId |
| `operator:reject_reroute` | decisionId |

---

## Project Structure

```
server/src/
├── config/                   env (Zod-validated), database, redis, logger
├── controllers/              auth, gps, signal, corridor, emergency, yolo, simulation
├── db/
│   └── seed.ts               Database seeder (users + signals)
├── middleware/               authenticate, authorize, errorHandler, validateRequest
├── models/                   8 Mongoose schemas — all with proper indexes
│   ├── User.ts
│   ├── EmergencyVehicle.ts
│   ├── GPSLog.ts             TTL index: auto-expires after 90 days
│   ├── Route.ts
│   ├── CorridorSession.ts
│   ├── Signal.ts
│   ├── OperationalModels.ts  Alert, ManualOverride, AuditLog, YOLODetection
│   └── TrafficModels.ts      TrafficSnapshot, RoutePrediction, RerouteDecision
├── routes/                   REST routers
├── services/
│   ├── decisionEngine.ts     Main GPS processing loop (EventEmitter)
│   ├── emergencyService.ts   Emergency creation pipeline
│   ├── googleMapsService.ts  Maps API wrapper with Redis caching
│   ├── auditService.ts       Immutable audit trail
│   ├── cloudStorageService.ts S3-compatible file storage
│   ├── tokenService.ts       JWT sign/verify
│   └── intelligence/
│       ├── corridorPlannerService.ts  Green corridor lifecycle
│       ├── etaService.ts              ETA computation with Maps fallback
│       ├── trafficPredictionService.ts Junction traffic state (Redis-cached)
│       ├── reroutePolicyService.ts    8-trigger reroute policy engine
│       ├── signalSelectionService.ts  Pre-green timing and restoration
│       └── conflictService.ts         Multi-vehicle corridor conflict detection
├── simulation/
│   └── gpsSimulator.ts       In-process GPS route playback
├── sockets/
│   └── socket.server.ts      Socket.IO setup, rooms, event handlers
├── types/
│   └── enums.ts              All shared enumerations
└── utils/
    └── geo.ts                Haversine, polyline decode, deviation score
```

---

## Security Notes

- JWT access tokens expire in 8h (configurable via `JWT_EXPIRES_IN`)
- Refresh tokens rotate on every use — old tokens are invalidated
- Passwords hashed with bcrypt (12 rounds)
- All operator routes require `operator` or `admin` role
- GPS coordinates validated server-side (`-90 ≤ lat ≤ 90`, `-180 ≤ lng ≤ 180`)
- Rate limiting: 500 req/min global, 120 req/min on GPS endpoint
- CORS restricted to `CORS_ALLOWED_ORIGINS` list
- YOLO service CORS restricted to backend origin only
- Tokens stored in `sessionStorage` (tab-scoped, not persisted across sessions)
- Audit log records every auth event, GPS update, signal change, and reroute decision

---

## License

MIT — see LICENSE file.
