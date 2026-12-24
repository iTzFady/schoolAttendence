# Development Guide

## Prerequisites

| Tool | Version | Notes |
| --- | --- | --- |
| .NET SDK | 10 | `dotnet --version` |
| Node.js | 24+ | pnpm workspace |
| pnpm | 12+ | `corepack enable && corepack prepare pnpm@12.4.2 --activate` |
| PostgreSQL | 16 + PostGIS 3.4 | `docker compose up -d` or local install |
| Docker | optional | For local PostGIS/MinIO and prod compose |
| Xcode / Android Studio | optional | Native builds/simulators |

## First run

```bash
git clone https://github.com/iTzFady/schoolAttendence.git
cd schoolAttendence
pnpm install
cp src/Iftiqad.Api/appsettings.Development.json.example src/Iftiqad.Api/appsettings.Development.json
docker compose up -d
pnpm dev
```

- API: `http://localhost:5080` (Scalar docs at `/scalar/v1` in Development)
- Web preview: `http://localhost:8081`
- Seeded accounts: see README.

The API in Development automatically applies EF migrations and seeds demo data (12 children, classes, buildings, accounts). Reset any time with `pnpm db:reset` then restart the API.

## Environment files

- Backend: `src/Iftiqad.Api/appsettings.Development.json` (gitignored) for local overrides; `appsettings.json` holds safe non-secret defaults. `.env.example` documents production env vars.
- Mobile: `mobile/.env` (gitignored) with:
  ```bash
  EXPO_PUBLIC_API_URL=http://localhost:5080/api/v1
  # EXPO_PUBLIC_SENTRY_DSN=...
  ```
  On a physical device use your Mac/PC LAN IP instead of localhost.

## Commands (from repo root)

| Command | Purpose |
| --- | --- |
| `pnpm dev` | API + Expo web concurrently (`scripts/dev.mjs`, no extra deps) |
| `pnpm dev:api` | API only |
| `pnpm dev:web` | Expo web only |
| `pnpm mobile:start` | Expo dev client |
| `pnpm mobile:ios` / `pnpm mobile:android` | Native builds |
| `pnpm test` | All tests |
| `pnpm test:api` | xUnit backend tests |
| `pnpm test:mobile` | Jest mobile tests |
| `pnpm typecheck` | TS strict check |
| `pnpm build` | API Release + web static export |
| `pnpm db:reset` | Clean local dev DB |
| `pnpm api:types` | Regenerate TS types from OpenAPI |

All mobile commands run via pnpm workspace (`pnpm --dir mobile ...` also works).

## Testing

```bash
pnpm test:api
```

- Requires PostgreSQL on `localhost:5432` (user/password `iftiqad` is fine).
- The fixture drops/recreates the `public` schema of `iftiqad_test` (or value of `IFTIQAD_TEST_DB`). **Never point `IFTIQAD_TEST_DB` at dev or production.**
- Tests set `Jobs__Mode=Inline`, seed their own data, and exercise real PostGIS queries.

```bash
pnpm test:mobile
pnpm typecheck
```

Jest runs in Node with WatermelonDB's LokiJS adapter and mocks native modules. i18n parity test fails if `ar.ts` and `en.ts` keys drift.

## Mobile development notes

- Expo Router routes live in `mobile/app/`; shared components under `mobile/src/`.
- Path alias `@/*` → `mobile/src/*`.
- Theme tokens in `mobile/src/theme/tokens.ts`; the app supports light, dark and system themes (Settings → Appearance).
- First launch shows a short bilingual onboarding intro; replay it from Settings.
- Offline state UX: every data screen handles loading, empty, error and offline/pending-sync states.
- Local DB schema version lives in `mobile/src/db/schema.ts`; migrations must be added when changing columns/tables. Logout wipes local DB.

## Signed builds with EAS

Prerequisites: Expo account, project linked with `pnpm --dir mobile exec eas init`, Apple Developer + Google Play credentials configured in EAS.

```bash
cd mobile
pnpm exec eas build --platform all --profile production
```

GitHub Actions workflow `.github/workflows/mobile-build.yml` runs the same build using the `EXPO_TOKEN` repository secret. Profiles are defined in `mobile/eas.json`:

- `development` — dev client build (internal distribution)
- `preview` — internal build for testers
- `production` — store build with auto-increment

## Conventions

- Keep API errors RFC 7807 with stable `code`.
- Never trust client-supplied `school_id`; use `X-School-Id` + membership.
- Add both Arabic and English strings for any user-facing mobile text.
- Soft delete tenant data; write audit entries for sensitive reveals/mutations.
- Keep `design/` and `docs/` out of git; product documentation lives in `documentation/` and `.github/assets/`.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| `Jwt:Key is missing` / production refuses startup | Set `Jwt__Key` (32+ bytes) and `Storage__SigningKey` in env |
| API can't connect to DB | Ensure PostGIS container is up; check `ConnectionStrings__Default` |
| Mobile can't reach API on device | Set `EXPO_PUBLIC_API_URL` to LAN IP/HTTPS URL |
| Jest cannot find modules after switching from npm | Delete `node_modules` and run `pnpm install` (hoisted linker configured in `pnpm-workspace.yaml`) |
| Web export blank after API URL change | Re-export with `pnpm build:web` / restart `pnpm dev:web` |
