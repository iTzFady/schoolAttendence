# API Reference

Base URL (local): `http://localhost:5080`  
All JSON, UTF-8. Enums are serialized as strings. Interactive OpenAPI/Scalar docs are available in Development at `/scalar/v1` and `/openapi/v1.json`.

## Conventions

### Headers

| Header | When | Notes |
| --- | --- | --- |
| `Authorization: Bearer <access_token>` | All `/api/v1/*` except auth endpoints and blob access | Access token lives 15 minutes |
| `X-School-Id: <guid>` | All school-scoped endpoints | Must match an active membership of the user |
| `Accept-Language: ar \| en` | Optional | Used for localized responses/notifications where supported |
| `Content-Type: application/json` | Mutating calls | Multipart only for photo upload endpoints |

### Errors — RFC 7807

Errors return `application/problem+json` with a stable `code` extension:

```json
{
  "type": "https://iftiqad.local/problems/location-differs",
  "title": "location_differs",
  "status": 409,
  "detail": "The new location is more than 100 m from the pinned building location.",
  "code": "LocationDiffers"
}
```

Common codes: `validation_failed`, `unauthorized`, `forbidden`, `not_found`, `conflict`, `row_version_conflict`, `LocationDiffers`, `rate_limited`, `school_required`, `season_overlap`.

### Pagination

List endpoints accepting pagination use `page` (1-based) and `pageSize` (clamped); responses include items plus total/page metadata where applicable. Sync pull is incremental instead of paginated.

### Health

- `GET /health` (anonymous) — `{ status: "ok" | "degraded", db, time }`, returns 503 when DB is down. Keep `/health/live` (process) and `/health/ready` (DB) aliases for orchestrators.

## Auth

| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/v1/auth/login` | `{ email, password }` → access token, refresh token, user profile, schools/roles. Rate-limited per IP. |
| `POST` | `/api/v1/auth/refresh` | Rotates refresh token; returns new access/refresh pair. |
| `POST` | `/api/v1/auth/logout` | Revokes current refresh token. |
| `POST` | `/api/v1/auth/forgot-password` | Always generic response; emails/queues reset link if account exists. |
| `POST` | `/api/v1/auth/reset-password` | `{ token, newPassword }`; revokes existing refresh tokens. |
| `POST` | `/api/v1/auth/accept-invite` | `{ token, fullName, password }`; activates invited staff account. |
| `GET` | `/api/v1/auth/me` | Current user + memberships/schools. |
| `PATCH` | `/api/v1/auth/me` | Update profile (name, phone, preferred language). |
| `POST` | `/api/v1/auth/change-password` | `{ currentPassword, newPassword }`. |
| `POST` | `/api/v1/auth/me/devices` | Register Expo push token. |
| `DELETE` | `/api/v1/auth/me/devices/{idOrToken}` | Unregister a device. |

Example:

```bash
curl -s -X POST http://localhost:5080/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"leader@iftiqad.local","password":"ChangeMe123!"}'
```

## School-scoped endpoints (`X-School-Id` required)

### Admin & school

| Method | Path | Role / notes |
| --- | --- | --- |
| `GET` | `/school` | School profile & settings |
| `PUT` | `/school` | SchoolAdmin updates profile/settings |
| `GET` | `/school/export` | SchoolAdmin data export |
| `GET` | `/staff` | Staff memberships |
| `POST` | `/staff` | Invite/attach staff member |
| `PUT` | `/staff/{userId}` | Update role/assignment |
| `DELETE` | `/staff/{userId}` | Deactivate membership |
| `GET` | `/classes` | Classes (role-filtered) |
| `GET` | `/classes/{id}` | Class detail |
| `POST/PUT/DELETE` | `/classes`, `/classes/{id}` | Manage classes (admin) |
| `GET/PUT` | `/classes/{id}/staff` | Class staff assignments |
| `GET` | `/classes/{id}/children` | Roster |
| `POST` | `/classes/{id}/promote` | Promote class children |
| `GET/POST` | `/class-staff` alias under classes above | — |
| `GET/POST/PUT/DELETE` | `/academic-years`, `/academic-years/{id}`, `/academic-years/{id}/current` | Academic year lifecycle |
| `GET/POST/PUT/DELETE` | `/custom-fields`, `/custom-fields/{id}` | Custom child fields |
| `GET` | `/audit-logs` | Admin audit trail (paged) |
| `GET` | `/imports`, `/imports/{id}` | Import jobs |
| `POST` | `/imports/children` | Upload spreadsheet import |
| `POST` | `/imports/{id}/map` | Map columns and finalize import |
| `GET` | `/notifications`, `/notifications/unread-count` | Current user notifications |
| `POST` | `/notifications/{id}/read`, `/notifications/read-all` | Mark read |
| `GET` | `/links/recent` | Recent family link suggestions |
| `POST` | `/suggestions/{id}/accept` / `dismiss` | Resolve family suggestion |

### Children & families

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/children` | Search/list accessible children (pagination, filters) |
| `GET` | `/children/lookup` | Fast lookup by name/phone |
| `POST` | `/children` | Create child + enrollment/household link |
| `GET/PUT` | `/children/{id}` | Profile (access-filtered) |
| `DELETE` | `/children/{id}` | Soft delete |
| `POST` | `/children/{id}/photo` | Upload child photo (multipart) |
| `PUT` | `/children/{id}/enrollment` | Change class enrollment |
| `POST` | `/children/{id}/move-household` | Move child to another household |
| `GET` | `/children/{id}/family` | Household + guardians + siblings (privacy-checked) |
| `GET` | `/children/{id}/contacts` | Contact logs |
| `POST` | `/children/{id}/contacts` | Log contact |
| `POST` | `/children/{id}/relationships` | Explicit child relationship (relative) |
| `DELETE` | `/children/{id}/relationships/{relId}` | Remove relationship |
| `GET` | `/children/{id}/suggestions` | Family link suggestions for child |
| `GET` | `/children/{id}/attendance`, `/attendance/summary` | Attendance history / summary |
| `GET` | `/children/{id}/timeline` | Unified child timeline (visits, contacts, attendance, season visits) |

### Households, guardians, buildings

| Method | Path | Description |
| --- | --- | --- |
| `GET/POST` | `/households` | List/create households |
| `GET/PUT/DELETE` | `/households/{id}` | Household detail/update/soft delete |
| `POST` | `/households/{id}/children` | Add child to household |
| `PUT` | `/households/{id}/building` | Change household building |
| `POST` | `/households/{id}/merge` | Merge duplicate households (`intoId`) |
| `GET/POST` | `/households/{id}/guardians` | Guardians (phone reveal audited) |
| `PUT/DELETE` | `/guardians/{id}` | Update/soft delete guardian |
| `GET/POST` | `/buildings` | List/create buildings |
| `GET/PUT/DELETE` | `/buildings/{id}` | Detail/update/soft delete |
| `PUT` | `/buildings/{id}/location` | Pin/move entrance (`force` for >100 m online only) |
| `POST` | `/buildings/{id}/merge` | Merge duplicate buildings |
| `GET/POST` | `/buildings/{id}/photos` | Location photos metadata/upload |
| `PUT` | `/buildings/{id}/photos/order` | Reorder photos |
| `PUT/DELETE` | `/photos/{id}` | Update caption/delete photo |
| `POST` | `/photos/{id}/confirm` | Confirm upload completion |

### Attendance

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/classes/{classId}/attendance/sessions` | Sessions for class |
| `POST` | `/classes/{classId}/attendance/sessions` | Open/create session |
| `POST` | `/classes/{classId}/attendance/quick` | Quick attendance (latest `marked_at` wins) |
| `GET` | `/attendance/sessions/{id}` | Session with records |
| `PUT` | `/attendance/sessions/{id}/records` | Save records |
| `POST` | `/attendance/sessions/{id}/close` | Close session |
| `GET` | `/classes/{classId}/attendance/summary` | Summary metrics |

### Radar, visits, plans, assignments

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/radar` | Nearby buildings with children/households (`lat`, `lng`, `radius`, `classId`, `sort`, `onlyMine`); excludes season-visited children |
| `GET` | `/radar/needs-pinning` | Unpinned buildings/households/remaining children |
| `GET/POST` | `/visits` | List/create visits |
| `GET/PUT/DELETE` | `/visits/{id}` | Visit detail/update/soft delete (row-version conflict aware) |
| `POST` | `/visits/{id}/children` | Add child to visit; outcome `Visited` marks active-season visit |
| `POST` | `/visits/{id}/photo` | Upload visit photo (signed/queued) |
| `POST` | `/media/sign` | Request signed upload/download metadata |
| `GET` | `/api/v1/blob/{**key}` | Signed local blob download/upload (outside auth group) |
| `GET/POST` | `/assignments`, `DELETE/PUT /assignments/{id}` | Staff assignments |
| `GET` | `/plans/day` | Day visit plan |
| `POST` | `/plans/{planId}/optimize` | Order stops by route proximity |
| `POST` | `/plans/{planId}/stops`, `PUT/DELETE /plan-stops/{stopId}` | Manage stops |

### Iftiqad seasons

| Method | Path | Role / description |
| --- | --- | --- |
| `GET` | `/iftiqad-seasons` | List seasons visible to caller; filters `classId`, `includeEnded`, `activeOnly` |
| `POST` | `/iftiqad-seasons` | Create season. SchoolAdmin: any class or school-wide (`classId=null`). ClassLeader: own class only. Body `{ name, classId?, startDate, endDate }` |
| `GET` | `/iftiqad-seasons/{id}` | Detail with progress and visited/remaining children |
| `PUT` | `/iftiqad-seasons/{id}` | Update name/dates (same role scope; overlap checked) |
| `POST` | `/iftiqad-seasons/{id}/close` | Close early |
| `POST` | `/iftiqad-seasons/{id}/reopen` | Reopen if dates still valid/not superseded |
| `DELETE` | `/iftiqad-seasons/{id}/children/{childId}/visited` | Undo season visit marking for a child |

Season DTO example:

```json
{
  "id": "0f9d5c4e-...",
  "name": "افتقاد ديسمبر 2026",
  "classId": "8c1a...",
  "className": "الصف الأول",
  "scope": "class",
  "startDate": "2026-12-01",
  "endDate": "2026-12-31",
  "isActive": true,
  "isClosed": false,
  "totalChildren": 6,
  "visitedCount": 2,
  "remainingCount": 4,
  "createdBy": "leader@iftiqad.local"
}
```

### Dashboard & reports

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/dashboard` | Home dashboard cards/metrics |
| `GET` | `/reports/attendance` | Attendance report (`format=json\|pdf\|xlsx`) |
| `GET` | `/reports/follow-up` | Follow-up/visits report (`format=json\|pdf\|xlsx`) |
| `GET` | `/reports/roster` | Class roster report |
| `GET` | `/reports/child/{id}` | Child report |

### Sync

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/sync/pull?since=` | Incremental pull (school-scoped, access-filtered). Includes classes, children, households, buildings, enrollments, relationships, attendance, visits, photos, suggestions, contacts, plans, assignments, notifications, iftiqad seasons and season visits. |
| `POST` | `/sync/push` | Batch mutations with client UUIDs/row versions (sessions, attendance, visits, visit edits/deletes, pins, contacts, relationships); returns per-item accepted/conflict/rejected results. Rate limit `sync`. |

## Auth flow summary

1. `POST /auth/login` → `{ accessToken, refreshToken, expiresAt, user, schools }`.
2. Client stores tokens in SecureStore; every school request sends `Authorization` + `X-School-Id`.
3. On `401`, client calls `/auth/refresh` once, retries; refresh failure logs out and wipes local data.
4. Logout revokes refresh token server-side and wipes WatermelonDB, SecureStore and query cache on device.

## Validation & conflicts

- DTO validation returns `400 validation_failed` with field errors map usable by mobile forms.
- Optimistic concurrency uses `row_version`; stale writes get `409 row_version_conflict` with `server` payload.
- See [BACKEND_DESIGN.md](BACKEND_DESIGN.md) for detailed service rules.
