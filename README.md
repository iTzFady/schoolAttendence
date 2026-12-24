<p align="center">
  <img src=".github/assets/social-preview.png" alt="Iftiqad — الافتقاد" width="100%" />
</p>

<p align="center">
  <strong>Arabic-first school attendance, household records and location-aware home-visit follow-up — online or offline.</strong>
</p>

<p align="center">
  <a href="https://github.com/iTzFady/schoolAttendence/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/iTzFady/schoolAttendence/actions/workflows/ci.yml/badge.svg" /></a>
  <a href="https://github.com/iTzFady/schoolAttendence/actions/workflows/mobile-build.yml"><img alt="Mobile build" src="https://github.com/iTzFady/schoolAttendence/actions/workflows/mobile-build.yml/badge.svg" /></a>
  <img alt="ASP.NET Core 10" src="https://img.shields.io/badge/ASP.NET_Core-10-512BD4?logo=dotnet&logoColor=white" />
  <img alt="Expo SDK 58" src="https://img.shields.io/badge/Expo_SDK-58-000020?logo=expo&logoColor=white" />
  <img alt="PostgreSQL + PostGIS" src="https://img.shields.io/badge/PostgreSQL-PostGIS-4169E1?logo=postgresql&logoColor=white" />
  <img alt="pnpm" src="https://img.shields.io/badge/pnpm-12-F69220?logo=pnpm&logoColor=white" />
</p>

## What is Iftiqad?

**Iftiqad (الافتقاد)** is a follow-up (home-visit / pastoral care) platform for schools and classes. It gives class leaders, teachers and school admins a reliable list of children and households, a **radar** that surfaces nearby homes that need a visit, and an **offline-first mobile app** that keeps working when the network does not.

- **Arabic-first RTL**, fully bilingual **English / العربية**, with an in-app language switch, first-launch onboarding, and **light / dark / system themes**.
- **Full account lifecycle** — login, forgot/reset password, invite acceptance, change password, and a unified child activity timeline.
- **Multi-tenant by design** — one database, every tenant row scoped by `school_id` with EF Core global query filters and an explicit `X-School-Id` header.
- **Offline-first sync** — client UUIDs and idempotent server writes, a local WatermelonDB mirror, outbox for visits and photos, and explicit 409 conflict handling.
- **Location-aware radar** — PostGIS distance queries, priority scoring, pinned building entrances, and >100 m pin corrections that require a fresh GPS reading online.
- **Privacy for minors** — private blob storage with short-lived signed URLs, audit logs, soft delete, and access-controlled guardian contact cards.
- **Iftiqad seasons** — class leaders and school admins open a follow-up season; children visited with outcome `Visited` are marked for the season and hidden from the radar, map and remaining lists until the season ends.
- **Production plumbing** — JWT access (15 min) + rotating refresh tokens (60 days), Hangfire jobs, RFC 7807 problem responses, per-tenant exports (PDF via QuestPDF, Excel via ClosedXML), Expo push notifications, and structured config validation.

<p align="center">
  <img src=".github/assets/screenshots/09-radar.png" width="30%" alt="Radar screen" />
  <img src=".github/assets/screenshots/28-followup.png" width="30%" alt="Follow-up list" />
  <img src=".github/assets/screenshots/24-child-family-online.png" width="30%" alt="Child profile and family" />
</p>

## Tech stack

| Layer | Choice | Why |
| --- | --- | --- |
| API | **ASP.NET Core 10** minimal APIs, Scalar/OpenAPI | Fast, typed, explicit endpoints, built-in auth/rate limiting/problem details |
| Data | **PostgreSQL 16 + PostGIS**, EF Core 10 | Transactions, spatial proximity queries, JSON settings, row-level tenant filtering |
| Jobs | **Hangfire** (PostgreSQL storage) or `Inline` for tests | Durable nightly stats/suggestions, retries, no extra broker needed |
| Files | Local private disk (HMAC signed URLs) or **S3 / MinIO / Cloudflare R2** | Photos never public; the app only sees short-lived URLs |
| Reports | **QuestPDF** + **ClosedXML** | Server-side PDF/Excel exports for staff |
| Mobile | **Expo SDK 58 / React Native 0.88 / TypeScript strict**, Expo Router | One codebase for iOS, Android and web preview |
| Local data | **WatermelonDB** (SQLite native / LokiJS on web & Jest) | Offline writes, reactive queries, sync primitives |
| State & UI | TanStack Query, Zustand, i18next, FlashList, react-native-svg, react-native-maps | Predictable server state, tiny local state, RTL parity, fast lists, radar visualization |
| Tooling | **pnpm workspace**, xUnit, Jest, GitHub Actions, EAS Build | One root command set, automated checks, signed store builds |

## Architecture at a glance

```mermaid
flowchart LR
  subgraph Client["Expo App (iOS / Android / Web)"]
    UI[Screens + RTL/LTR + Dark mode]
    DB[(WatermelonDB\nlocal mirror)]
    Outbox[Outbox\nvisits · photos]
    UI --> DB
    UI --> Outbox
  end

  subgraph Edge["Cloudflare"]
    CF[Cloudflare Tunnel\nTLS · DDoS · WAF]
  end

  subgraph Server["Home server · Docker Compose"]
    API[ASP.NET Core API\nJWT · Sync · Radar · Seasons]
    Jobs[Hangfire workers]
    Blob[(Private blob volume\nor S3/R2)]
    DB2[(PostgreSQL + PostGIS)]
    API --> Jobs
    API --> Blob
    API --> DB2
    Jobs --> DB2
  end

  Client -- "HTTPS REST\nBearer token + X-School-Id" --> CF
  CF --> API
```

The phone is the source of truth for offline edits until they sync. Every sync push is idempotent on client UUIDs; conflicts return RFC 7807 `409` with the server copy. Pull is incremental (`since`) and school-scoped. The API is stateless (apart from refresh tokens/jobs), so extra API replicas can sit behind Cloudflare Tunnel if you outgrow a single home server.

## Repository layout

```text
.
├─ src/
│  ├─ Iftiqad.Domain/          # Entities & enums (tenants, children, visits, seasons)
│  ├─ Iftiqad.Application/     # Services: access control, radar, visits, sync, seasons
│  ├─ Iftiqad.Infrastructure/  # EF Core/PostGIS, storage, email, push, jobs, reports
│  └─ Iftiqad.Api/             # Minimal API endpoints, auth, middleware, config
├─ tests/Iftiqad.Tests/        # xUnit integration tests against real PostGIS DB
├─ mobile/                     # Expo Router app (screens, sync, i18n, theme, tests)
├─ documentation/              # Architecture, API, backend design, deployment, development
├─ deploy/                     # Production compose, Cloudflare Tunnel & backup scripts
├─ scripts/dev.mjs             # Root `pnpm dev` runner (API + Expo web)
├─ .github/workflows/          # CI + EAS signed mobile build
├─ Dockerfile                  # Multi-stage production API image
├─ docker-compose.yml          # Local PostGIS + MinIO
└─ requests.http               # Ready-to-run API tour
```

## Quick start with pnpm

**Prerequisites:** .NET SDK 10, Node.js 24+, pnpm 12, PostgreSQL 16 with PostGIS (or `docker compose up -d`), optionally Docker for MinIO/S3.

```bash
# 1. Install JS workspace dependencies
pnpm install

# 2. Start local PostGIS (+ MinIO if you want S3 storage)
docker compose up -d

# 3. Configure API dev settings (copy and adjust if needed)
cp src/Iftiqad.Api/appsettings.Development.json.example src/Iftiqad.Api/appsettings.Development.json

# 4. Run API (http://localhost:5080) + Expo web together
pnpm dev
```

Open **http://localhost:8081** for the web preview, or use `pnpm mobile:start` / `pnpm mobile:ios` / `pnpm mobile:android` for a dev build. The development database auto-migrates and seeds demo data on first API start.

### Seeded accounts (development only)

Password for all seeded accounts: `ChangeMe123!`

| Email | Role | Access |
| --- | --- | --- |
| `admin@iftiqad.local` | SchoolAdmin | Whole school, seasons, staff, imports, exports |
| `leader@iftiqad.local` | ClassLeader | Classes 1 & 2, seasons for own classes, shifts & plans |
| `teacher@iftiqad.local` | Teacher | Class 1 follow-up and visits |
| `teacher2@iftiqad.local` | Teacher | Classes 2 & 3 |
| `viewer@iftiqad.local` | Viewer | Read-only |

Demo school: `مدرسة القديس مارمرقس`, 12 children, buildings b1–b3 pinned, b4–b5 unpinned.

### Root commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | Runs API + Expo web with prefixed logs and clean Ctrl+C shutdown |
| `pnpm dev:api` | API only on `http://localhost:5080` |
| `pnpm dev:web` | Expo web only |
| `pnpm test` | Backend xUnit + mobile Jest suites |
| `pnpm test:api` | Backend integration tests (uses `iftiqad_test`, never the dev DB) |
| `pnpm test:mobile` | Jest unit tests |
| `pnpm typecheck` | TypeScript strict check |
| `pnpm build` | Release API build + static Expo web export |
| `pnpm mobile:start` | Expo dev client start |
| `pnpm mobile:ios` / `pnpm mobile:android` | Local native builds |
| `pnpm db:reset` | Drops/recreates the local dev schema (next API start reseeds) |
| `pnpm api:types` | Regenerates TypeScript API types from the running OpenAPI doc |

## Configuration

All backend settings can be supplied as environment variables (`__` maps to `:` in ASP.NET Core). See [`.env.example`](.env.example). Key settings:

- `ConnectionStrings__Default` — PostgreSQL/PostGIS connection.
- `Jwt__Key`, `Jwt__Issuer`, `Jwt__Audience` — JWT signing config. **Production refuses to start with a missing/short/dev key.**
- `Storage__Provider` (`Local` or `S3`), `Storage__RootPath` / S3 credentials, `Storage__SigningKey`.
- `Jobs__Mode` (`Hangfire` or `Inline`), `Email__Mode` (`Log` or `Smtp`).
- `Cors__Origins__0..n`, `App__ResetPasswordUrl` and `App__InviteUrl` (deep links in reset/invite emails).
- `Observability__OtlpEndpoint` (optional OpenTelemetry traces/metrics).

Mobile configuration is read from `mobile/.env` (`EXPO_PUBLIC_API_URL`, optional Sentry DSN). See [`mobile/.env.example`](mobile/.env.example).

## Production on a home server

The recommended stack is **Linux + Docker Compose + Cloudflare Tunnel**:

- No inbound ports or router port-forwarding; Cloudflare terminates TLS, absorbs DDoS, and gives a stable hostname.
- PostGIS, API + Hangfire, and private blob volume run as containers with healthchecks and restart policies.
- `pg_dump` backups on a timer with retention + off-site copy instructions.
- Secrets live only in a server-side `.env` (never committed), and the API validates them at startup.

Full steps, hardening checklist and scale guidance: [`documentation/DEPLOYMENT.md`](documentation/DEPLOYMENT.md). Ready-to-use files: [`deploy/docker-compose.prod.yml`](deploy/docker-compose.prod.yml), [`Dockerfile`](Dockerfile), [`deploy/backup.sh`](deploy/backup.sh).

### Signed mobile builds with GitHub Actions

[`.github/workflows/mobile-build.yml`](.github/workflows/mobile-build.yml) builds and signs iOS + Android through **EAS Build** using `expo/expo-github-action`. Add one repository secret:

- `EXPO_TOKEN` — expo.dev → Account settings → Access tokens.

Then trigger **Actions → Mobile signed build → Run workflow** (or push a `v*` tag). EAS stores/uses your Apple and Android signing credentials; run `pnpm --dir mobile exec eas init` once locally to link the Expo project.

## Documentation

- [Architecture & system design](documentation/ARCHITECTURE.md) — sync protocol, multi-tenancy, radar, seasons, security model.
- [API reference](documentation/API.md) — endpoint map, auth flow, errors, headers, examples.
- [Backend design](documentation/BACKEND_DESIGN.md) — domain model, services, jobs, storage, reports.
- [Development guide](documentation/DEVELOPMENT.md) — pnpm commands, tests, EAS, conventions, troubleshooting.
- [Deployment guide](documentation/DEPLOYMENT.md) — home server stack, Cloudflare Tunnel, backups, scaling, release checklist.

## Testing

```bash
pnpm test            # both suites
pnpm test:api        # 30 xUnit integration tests (PostGIS required)
pnpm test:mobile     # Jest unit tests (offline sync, seasons, visit edit/delete queue, geo, priority, i18n, photo queue)
pnpm typecheck       # TS strict
pnpm build           # Release API + web export
```

Backend tests drop/recreate the `iftiqad_test` schema and run against real PostgreSQL + PostGIS. Override with `IFTIQAD_TEST_DB`; never point it at production or your dev database.

## License

No license has been granted yet. All rights reserved unless a license file is added by the repository owner.
