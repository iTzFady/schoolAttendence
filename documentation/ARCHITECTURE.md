# Architecture & System Design

## 1. Goals and constraints

Iftiqad is built for real home-visit follow-up work where connectivity, Arabic RTL UI and privacy of minors matter more than flashy complexity.

| Constraint | Design response |
| --- | --- |
| Staff work in homes with weak/no signal | Offline-first local mirror, local outbox, idempotent sync, conflicts surfaced explicitly |
| One deployment serves multiple schools | Single database, `school_id` on tenant tables, EF global query filters, `X-School-Id` header validated against membership |
| Minors' photos and phone numbers are sensitive | Private storage + short-lived signed URLs, audit log for contact reveals and changes, soft delete, per-school export |
| Arabic-first with English | i18next parity tests, RTL layout via `I18nManager`/direction-aware styles, bilingual backend emails/push where enabled |
| Home server hosting | Stateless API behind Cloudflare Tunnel, PostgreSQL/PostGIS, Hangfire using PostgreSQL storage (no broker needed) |

## 2. High-level components

```mermaid
flowchart TB
  subgraph Mobile["mobile/ — Expo App"]
    Screens[Expo Router screens]
    Theme[Design tokens + dark/light theme]
    Queries[TanStack Query + WatermelonDB]
    LocalDB[(WatermelonDB\nclasses · children · households · buildings\nenrollments · visits · seasons · outbox)]
    Store[Zustand auth/settings store]
    Screens --> Queries --> LocalDB
    Screens --> Theme
    Screens --> Store
  end

  subgraph API["src/Iftiqad.Api"]
    Endpoints[Minimal API endpoints\n/api/v1/*]
    Auth[JWT auth + refresh tokens]
    Tenant[TenantMiddleware + RequireSchoolFilter]
    Limit[Rate limiter: auth / sync]
    Err[RFC 7807 exception handler]
    Endpoints --> Auth --> Tenant --> Limit --> Err
  end

  subgraph App["src/Iftiqad.Application"]
    Services[ChildAccess · RadarService · VisitService\nSeasonService · SyncService · DashboardService...]
  end

  subgraph Infra["src/Iftiqad.Infrastructure"]
    EF[AppDbContext + PostGIS]
    Storage[Local / S3 signed blobs]
    Push[Expo push]
    Email[Log / SMTP]
    Jobs[Hangfire / Inline]
    Reports[QuestPDF + ClosedXML]
  end

  PG[(PostgreSQL 16 + PostGIS)]
  Mobile -- "HTTPS + Bearer + X-School-Id" --> Endpoints
  Endpoints --> Services --> EF --> PG
  Services --> Storage
  Services --> Jobs
  Services --> Reports
  Services --> Push
  Services --> Email
```

## 3. Multi-tenancy and authorization

- **Entities**: `TenantEntity` carries `SchoolId`; `AppDbContext` applies `HasQueryFilter(e => e.SchoolId == _tenant.SchoolId)` for school-owned data.
- **Tenant resolution**: `TenantMiddleware` reads `X-School-Id`; `RequireSchoolFilter` rejects school-scoped endpoints when the header is missing or the user has no active `SchoolMembership` for that school. Non-school endpoints (`/auth/*`, `/me`, `/health`, `/api/v1/blob/*`) are handled separately.
- **Roles** (`SchoolMembership.Role`): `OrgAdmin`, `SchoolAdmin`, `ClassLeader`, `Teacher`, `Viewer`.
- **`ChildAccess` service** centralizes "which children can this user see/touch?":
  - `SchoolAdmin`/`OrgAdmin`/`Viewer` see the whole school (Viewer is read-only).
  - `ClassLeader` sees children enrolled in classes where they have an active class assignment.
  - `Teacher` sees their assigned classes plus children covered by an active `ChildAccessGrant`.
- Endpoint handlers call `ChildAccess` for child, household, visit, family-contact and report operations instead of re-implementing rules.

## 4. Offline sync protocol

### Local mirror

The mobile app mirrors the school dataset into WatermelonDB tables: classes, children, households, guardians, buildings, enrollments, relationships, sessions/attendance, visits, visit photos metadata, suggestions, contacts, plans/assignments, notifications, **iftiqad seasons and season visits**, plus an outbox.

### Pull

`GET /api/v1/sync/pull?since=<ISO timestamp>` returns rows changed since the last pull for the active school (plus access-filtered rows for restricted roles). The client applies rows in a single WatermelonDB batch and advances its sync cursor only after success. A logout wipes the local database and secure tokens.

### Push

`POST /api/v1/sync/push` accepts batched mutations with **client-generated UUIDs**:

| Mutation | Idempotency | Conflict behavior |
| --- | --- | --- |
| `visit.create` | upsert on `(SchoolId, ClientId)` | Latest server `row_version` returned |
| `visit.update` | optimistic `row_version` check | `409` with RFC 7807 problem + server copy |
| `visit.delete` | soft delete; repeated delete is a no-op | — |
| `attendance.mark` | latest `marked_at` wins per child/session | Older timestamp never overwrites newer |
| `building.pin` | location source + accuracy + captured time; >100 m diff from existing pin returns `409 LocationDiffers` unless forced online | Server copy returned for client to resolve |
| photo upload | queued separately, idempotent via photo client id | Retried when online |

Sync responses include per-item results plus a new cursor. The API rate limits sync per user (`RateLimits:SyncPerMinute`, default 120/min).

### Why not always-online?

During a visit the leader may be in a basement flat with no signal. Marking the visit, adding children to the visit, and queuing a building/visit photo happen locally first; sync retries in the background. The UI clearly shows offline banners, pending outbox count and sync errors.

## 5. Radar & location logic

- Buildings store a PostGIS `Point` (WGS84, SRID 4326) once an entrance location is pinned from a real GPS reading.
- `GET /api/v1/radar?lat=&lng=&radius=&classId=&sort=&onlyMine=` computes distance with PostGIS and returns buildings → households → children, decorated with:
  - priority score from `ChildStats` (attendance, days since last visit, absences),
  - last visit time, consecutive absences, "is mine" flag.
- **Pin rule**: updating a building location with a new pin more than **100 m** from the stored pin returns `409` with code `LocationDiffers` unless the client explicitly sends `force=true` *and* is online with a fresh location reading. This prevents accidental remote pin drift.
- **Needs pinning** lists unpinned buildings/households/children so a leader can pin as they walk by.
- **Offline/unpinned UX**: the web build uses the native map fallback where maps are unavailable; the radar sweep animation is a lightweight `react-native-svg` + `Animated` component.

### Iftiqad seasons and the radar

An **Iftiqad season** is a named follow-up campaign with a start/end date, scoped either to a class or to the whole school.

- **Who creates/manages**: `SchoolAdmin` can create a season for any class or school-wide; `ClassLeader` can create/manage seasons for classes they lead. Only one active (non-overlapping, non-closed) season per scope is allowed.
- **What marks a child visited**: saving a visit with outcome `Visited` (including a household visit where the child is a `VisitChild`) automatically records a season visit for matching active seasons (class season for the child's current class and/or active school-wide season). Other outcomes (`Phoned`, `Refused`, etc.) do not mark the child visited for the season.
- **What hides**: while a season is active, children marked visited are excluded from:
  - `GET /api/v1/radar` results,
  - `GET /api/v1/radar/needs-pinning` (remaining list),
  - map pins derived from remaining children.
  Buildings themselves stay visible on the map even if all children in them are visited; only visited children disappear. Profile/history still shows the season status and visit history.
- **Ending/reopening**: closing a season (or passing its end date) restores normal visibility; historical `season_visits` rows are preserved. A new season starts with an empty visited set.
- **Progress**: season DTOs include `totalChildren`, `visitedCount`, `remainingCount`; staff can open a season detail to see visited/remaining children and undo a season visit if it was recorded by mistake.

Season data is included in sync pull so the mobile app can apply the same visibility rules locally even while offline.

## 6. Attendance, priority and notifications

- Attendance sessions belong to a class/date; records per child have `status` and `marked_at`. **Latest `marked_at` wins** during sync and conflict resolution.
- Nightly Hangfire jobs:
  - `StatsUpdater.RecomputeAllAsync` — recomputes per-child absence/days-since-visit stats and sends absence alerts/push for children crossing configured thresholds.
  - `SuggestionJob.RunAllAsync` — proposes family links between children sharing a household/guardian signal; staff accept/dismiss suggestions.
  - `SuggestionJob.ExpireGrantsAsync` — expires time-limited access grants.
- Notifications are persisted per user in `notifications` and exposed via `/notifications`, `/notifications/unread-count`, mark-one/all read. Expo push tokens live on `devices`.

## 7. Security & privacy model

- **Transport**: TLS terminated at Cloudflare; `UseForwardedHeaders` consumes forwarded IP/proto in production so rate limiting and HTTPS redirects see the real client. HSTS enabled in production.
- **Auth**: short-lived JWT access tokens (15 min) signed with HS256; refresh tokens are random opaque values stored hashed, rotated on each refresh, 60-day lifetime, revoked on logout/password reset.
- **Secrets**: production startup fails on missing/short JWT key or default signing key; all secrets from environment/secret store. Development-only fallbacks are gated by `ASPNETCORE_ENVIRONMENT=Development`.
- **Blobs**: private bucket/folder; download/upload URLs are HMAC-signed (or S3 presigned) with short TTL. Photos are never served from a public bucket.
- **Privacy**:
  - guardian phone numbers only appear through family-contact endpoints guarded by `ChildAccess`; revealing a guardian number writes a `ViewFamilyContact` audit log entry,
  - soft delete on tenant records; admin export (`GET /school/export`) provides per-school portability,
  - audit logs for sensitive actions; structured logs avoid logging secrets/phone lists.
- **Input validation**: request DTO validation + domain checks; consistent RFC 7807 errors with `code` extension consumed by mobile forms.
- **Rate limiting**: auth endpoints tight per-IP; sync per-user token bucket; CORS restricted to configured origins.

## 8. Deployment topology

- Single Linux host with Docker Compose: `postgres` (PostGIS), `api` (ASP.NET Core + Hangfire), optional `minio` or S3/R2, `cloudflared`.
- No ports published to the host; Cloudflare Tunnel makes outbound connections only.
- Backups: nightly `pg_dump` with retention + off-site copy; blob volume snapshot or S3 versioning.
- Scaling path: API is stateless; add replicas behind an internal load balancer/Cloudflare Tunnel when needed, with `Jobs:Server=false` on non-primary replicas (or move Hangfire to a dedicated container). PostgreSQL connection pool sizing follows CPU count. Move blobs to R2/S3 early to avoid shared-volume constraints.

See [DEPLOYMENT.md](DEPLOYMENT.md) for exact compose/env/runbook.
