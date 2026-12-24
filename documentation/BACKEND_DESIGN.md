# Backend Design

## Solution layout

| Project | Responsibility |
| --- | --- |
| `src/Iftiqad.Domain` | Entities, enums, tenant base types, location helpers |
| `src/Iftiqad.Application` | Use-case services and interfaces: auth/user context, access control, radar, visits, sync, seasons, attendance, dashboard, reports, account lifecycle |
| `src/Iftiqad.Infrastructure` | EF Core + Npgsql/PostGIS, migrations, blob storage (Local/S3), SMTP/log email, Expo push, Hangfire/Inline jobs, PDF/Excel exporters, seeded demo data |
| `src/Iftiqad.Api` | Minimal API endpoint mapping, JWT authentication, tenant middleware, rate limiting, RFC 7807 error handling, CORS/forwarded headers/HTTPS, health checks, OpenAPI |
| `tests/Iftiqad.Tests` | Integration tests using `WebApplicationFactory` and a real PostgreSQL/PostGIS test DB |

## Domain model (core)

```mermaid
erDiagram
  School ||--o{ SchoolMembership : has
  User ||--o{ SchoolMembership : joins
  School ||--o{ SchoolClass : has
  School ||--o{ Building : has
  School ||--o{ IftiqadSeason : runs
  SchoolClass ||--o{ ChildEnrollment : enrolls
  Child ||--o{ ChildEnrollment : in
  Household ||--o{ Child : contains
  Building ||--o{ Household : houses
  Household ||--o{ Guardian : has
  Child ||--o{ VisitChild : visited
  Visit ||--o{ VisitChild : includes
  Child ||--o{ ChildStats : computed
  Child ||--o{ AttendanceRecord : marked
  AttendanceSession ||--o{ AttendanceRecord : records
  IftiqadSeason ||--o{ IftiqadSeasonVisit : tracks
  Child ||--o{ IftiqadSeasonVisit : visited_in
```

Key entities:

- `Organization`, `School`, `User`, `SchoolMembership`, `RefreshToken`, `PasswordToken`, `Device`
- `AcademicYear`, `SchoolClass`, `ClassStaff`
- `Building` (PostGIS `Point`, pin metadata), `Household`, `Guardian`, `Child`, `ChildEnrollment`, `ChildRelationship`, `FamilyLinkSuggestion`, `CustomFieldDefinition`
- `AttendanceSession`, `AttendanceRecord`
- `Visit`, `VisitChild`, `LocationPhoto` (building/visit photos), `ContactLog`
- `ChildAccessGrant`, `VisitAssignment`, `VisitPlan`, `VisitPlanStop`
- `ChildStats`, `Notification`, `AuditLog`, `ImportJob`
- `IftiqadSeason`, `IftiqadSeasonVisit`

All tenant entities inherit `TenantEntity` (`SchoolId`, timestamps, soft-delete fields, `RowVersion` where concurrency matters).

## Core services

| Service | Rules |
| --- | --- |
| `ChildAccess` | Computes accessible child set per user/role/class/grants; enforces read/write checks on child, household, visit, family and report endpoints |
| `RadarService` | Clamps radius 50–5000 m, PostGIS `ST_Distance`, priority sorting, "only mine" filter, building/household grouping, excludes children visited in active Iftiqad seasons (and fully-pinned logic for needs-pinning) |
| `VisitService` | Create/update/delete visits; client id upsert; row-version checks; add children; when outcome is `Visited` (or when a visit child is added to a `Visited` visit), calls `IftiqadSeasonService.MarkVisited` for active applicable seasons |
| `IftiqadSeasonService` | Season CRUD with role/scope checks, date validation, overlap prevention (same scope), progress counts, visited/remaining children, close/reopen, undo visit, `IsChildVisited` helper used by radar/needs-pinning/sync |
| `SyncService` | Pull rows since cursor; push idempotent batch with per-item results; conflict response includes server copy |
| `DashboardService` | Aggregates home metrics (children, absences, visits due, season progress) |
| `AuthService` (endpoints + services) | Login/refresh rotation/logout, password reset, invite acceptance, profile update, password change, device registration |
| `StatsUpdater` / `SuggestionJob` | Nightly Hangfire jobs for child stats, absence alerts/push, family link suggestions, grant expiry |
| `ReportExporter` | QuestPDF PDFs and ClosedXML XLSX; generated on demand via report endpoints |
| `FileStorage` | Local HMAC-signed blob URLs or S3/MinIO/R2 presigned URLs; paths validated; private by default |
| `PushSender` | Expo push batches (chunked by 100), never fails calling job |

## Iftiqad seasons — detailed rules

- **Scope**: `ClassId == null` is school-wide; otherwise class-scoped. `SchoolAdmin` may create any scope; `ClassLeader` only for classes they have an active `ClassStaff` assignment in.
- **Dates**: `startDate <= endDate`. Active = today between dates (school timezone) and `!IsClosed`. Overlap prevention: no other non-closed season of the same scope whose date range intersects.
- **Visibility**: active seasons applicable to a child are: active school-wide seasons plus active seasons for the child's current active class(es). A child is "season-visited" if any `IftiqadSeasonVisit` exists for such a season.
- **Marking**: automatic when a visit outcome is `Visited` for the visit child. Re-marking is idempotent (unique `SeasonId + ChildId`). Unmarking via endpoint or if no remaining `Visited` visit? The explicit undo endpoint removes the season visit row.
- **Hiding**: radar and needs-pinning exclude season-visited children. Buildings are retained; a household/building with only visited children simply has no visible child entries. Mobile applies the same filter locally using synced `iftiqad_seasons` and `iftiqad_season_visits`.
- **Restoration**: closing/ending season stops hiding; historical rows retained for reporting and child profile.

## Sync implementation notes

- `SyncService.PullAsync` builds rows filtered by `SchoolId` and accessible children, with `UpdatedAt > since` (and soft-delete tombstones where supported).
- `SyncService.PushAsync` processes ordered mutations inside a transaction per batch; duplicate client IDs return existing entity as success (idempotent retries).
- Attendance upsert compares `MarkedAt` timestamps; an older timestamp never overwrites a newer server record.
- Building location update applies 100 m rule; `force=true` only accepted when request is online/authorized; conflict code `LocationDiffers` includes server location.
- `iftiqad_seasons` and `iftiqad_season_visits` rows are part of pull payload so offline UI can hide visited children.

## Storage & privacy

- Default local provider writes under `Storage:RootPath` (`App_Data/blob`), which is a private Docker volume in production. URLs are signed with HMAC-SHA256 (`Storage:SigningKey`, fallback `Jwt:Key` only in Development) and expire quickly.
- S3 provider works with MinIO, AWS S3 and Cloudflare R2 using `Storage:ServiceUrl` etc.
- Guardian phone reveal and sensitive admin actions write `AuditLog` (`ViewFamilyContact`, merge, delete, export, etc.).
- Soft delete: `DeletedAt` set; global query filters hide deleted rows; admin export can include metadata.
- School export endpoint produces a per-school archive.

## Jobs

Hangfire uses PostgreSQL storage from the same connection string; no Redis required. Recurring jobs registered at startup:

- `stats-nightly` (01:00) — `StatsUpdater.RecomputeAllAsync`
- `suggestions-nightly` (02:00) — `SuggestionJob.RunAllAsync`
- `grant-expiry-nightly` (03:00) — `SuggestionJob.ExpireGrantsAsync`

`Jobs:Mode=Inline` runs jobs synchronously in-process/test mode.

## Observability & operations

- Structured request logging (Serilog when enabled), `/health` endpoint, RFC 7807 error handler, startup config validation.
- Optional OpenTelemetry metrics/traces via `Observability__OtlpEndpoint` (see `.env.example`).
- Production containers run as non-root, with healthchecks, persistent volumes for SQLite/blob/uploads/logs, and automatic DB migration opt-in via `Database:MigrateOnStartup=true` with a documented backup-before-migrate runbook.

## Testing strategy

- xUnit integration tests spin up the real API with `WebApplicationFactory`, migrate a dedicated PostGIS database, and cover auth, tenancy, child access, radar/pinning, visits, sync conflicts, attendance latest-wins, family privacy/audit, seasons, exports.
- Mobile Jest tests cover geo/distance, priority scoring, outcome labels, i18n parity, sync mapping/conflict logic, photo queue.
- CI runs backend tests with `postgis/postgis:16-3.4` service, mobile typecheck/Jest/web export, and a signed EAS build workflow for releases.
