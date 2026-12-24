# Deployment Guide — Home Server (Linux + Docker + Cloudflare Tunnel)

## Recommended stack

| Piece | Recommendation | Why |
| --- | --- | --- |
| OS | Ubuntu LTS / Debian stable | Predictable Docker host |
| Reverse proxy / edge | **Cloudflare Tunnel (`cloudflared`)** | Outbound-only tunnel; no open ports, automatic TLS, DDoS/WAF, hides home IP |
| Runtime | Docker Engine + Compose plugin | Reproducible containers |
| Database | `postgis/postgis:16-3.4` container + volume | Spatial radar queries; self-hosted data |
| API + jobs | `Dockerfile` image, ASP.NET Core 10 + Hangfire in-process | One small service, stateless HTTP |
| Blobs | Local Docker volume (default) or **Cloudflare R2 / MinIO** | Private photos; R2 recommended once you have multiple replicas or want off-site durability |
| Backups | Nightly `pg_dump` + volume backup + off-site copy | Fast restore, ransomware resilience |
| Monitoring | `/health` checks, container logs, optional Uptime Kuma / Grafana Cloud OTLP | Catch failures early |

> Do **not** port-forward 5432/8080 to the internet. Cloudflare Tunnel is the only public path.

## 1. Prepare the server

```bash
sudo apt update && sudo apt install -y curl git ca-certificates
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker "$USER"   # log out/in
mkdir -p /srv/iftiqad && cd /srv/iftiqad
git clone https://github.com/iTzFady/schoolAttendence.git app
cd app
```

## 2. Configure secrets

```bash
cp .env.example .env
chmod 600 .env
openssl rand -base64 48   # use for Jwt__Key
openssl rand -base64 48   # use for Storage__SigningKey
openssl rand -base64 32   # use for POSTGRES_PASSWORD
```

Edit `.env` for production (at minimum):

```dotenv
ASPNETCORE_ENVIRONMENT=Production
ConnectionStrings__Default=Host=postgres;Port=5432;Database=iftiqad;Username=iftiqad;Password=<strong-db-password>;Maximum Pool Size=100
Jwt__Key=<48-byte-random>
Storage__SigningKey=<48-byte-random>
Storage__Provider=Local
Storage__RootPath=/app/App_Data/blob
Storage__PublicBaseUrl=https://api.yourdomain.com
Jobs__Mode=Hangfire
Email__Mode=Smtp
Email__Host=smtp.resend.com
Email__Port=587
Email__User=resend
Email__Password=<smtp-password>
Email__From=no-reply@yourdomain.com
Email__FromName=Iftiqad — الافتقاد
App__ResetPasswordUrl=iftiqad://reset-password?token={token}
App__InviteUrl=iftiqad://accept-invite?token={token}
Cors__Origins__0=https://app.yourdomain.com
Push__Enabled=true
Observability__OtlpEndpoint=
POSTGRES_USER=iftiqad
POSTGRES_PASSWORD=<same strong-db-password>
POSTGRES_DB=iftiqad
TUNNEL_TOKEN=<cloudflare-tunnel-token>
Database__MigrateOnStartup=true
ADMIN_EMAIL=admin@yourdomain.com
ADMIN_PASSWORD=<initial-admin-password-for-seed>
```

The API validates required secrets on startup and refuses weak/missing keys in Production.

## 3. Create the Cloudflare Tunnel

1. Add your domain to Cloudflare (free plan is fine).
2. Zero Trust dashboard → **Networks → Tunnels → Create a tunnel** → Cloudflared → name `iftiqad-home`.
3. Copy the tunnel token into `TUNNEL_TOKEN` in `.env`.
4. Add a **Public hostname**:
   - Subdomain `api`, domain `yourdomain.com` → service `HTTP` → `api:8080`.
   - Optional: `app` → served from static Expo web hosting or a web container.
5. No `cloudflared` config file is needed when using the token (dashboard-managed). For locally-managed config see `deploy/cloudflared/config.yml.example`.

## 4. Start the stack

```bash
docker compose -f deploy/docker-compose.prod.yml --env-file .env up -d --build
docker compose -f deploy/docker-compose.prod.yml --env-file .env ps
docker compose -f deploy/docker-compose.prod.yml --env-file .env logs -f api
```

The Compose file sets `Database__MigrateOnStartup=true` for the API by default, applies EF migrations on boot (with an advisory lock in migrations), and starts Hangfire recurring jobs. For zero-downtime later, run migrations as a separate one-shot container before replacing API replicas.

Check:

```bash
curl -fsS https://api.yourdomain.com/health
```

Create your real admin account via the seeded bootstrap (`Seed:AdminEmail` / `Seed:AdminPassword`) or the admin API, then disable demo seeding. **Never enable `Seed__DemoData` in production.**

## 5. Point the mobile app at production

Build the app with:

```bash
EXPO_PUBLIC_API_URL=https://api.yourdomain.com/api/v1 pnpm --dir mobile exec eas build --platform all --profile production
```

Set the same env in `mobile/eas.json` (`production.env.EXPO_PUBLIC_API_URL`) or EAS environment variables. Signing: add `EXPO_TOKEN` secret in GitHub → Actions → Mobile signed build.

## 6. Backups and restores

Install the backup script on the host:

```bash
sudo mkdir -p /srv/backups/iftiqad
sudo crontab -e
# 02:30 daily
30 2 * * * /srv/iftiqad/app/deploy/backup.sh >> /var/log/iftiqad-backup.log 2>&1
```

`deploy/backup.sh` runs `pg_dump` inside the Postgres container, gzips, applies 14-day retention, and prints a summary. Also back up the blob volume (`docker run --rm -v iftiqad_iftiqad_blobs:/data -v /srv/backups/iftiqad:/backup alpine tar czf /backup/blobs-$(date +%F).tgz -C /data .`). Copy both to off-site storage (Cloudflare R2, Backblaze B2, or `rclone`).

Restore drill (test quarterly):

```bash
gunzip -c /srv/backups/iftiqad/iftiqad-YYYY-MM-DD.sql.gz | \
  docker compose -f deploy/docker-compose.prod.yml exec -T postgres psql -U iftiqad -d iftiqad
```

## 7. Operations checklist

- [ ] No host ports published; Cloudflare Tunnel only.
- [ ] `.env` chmod 600, not in git, different strong JWT/storage/DB secrets.
- [ ] `ASPNETCORE_ENVIRONMENT=Production`; demo seeding off.
- [ ] SMTP tested (forgot password / invite).
- [ ] Push notifications: Expo project + `Push` token configured; tested on physical device.
- [ ] HTTPS working through Cloudflare; WAF rate limiting optional.
- [ ] Backups scheduled + one restore tested.
- [ ] Disk alerts (Docker logs, blobs, DB), `restart: unless-stopped` on all services.
- [ ] EAS signed builds installed on real iOS + Android devices.
- [ ] Security updates: patch host + rebuild API image monthly (`git pull && compose build`).

## 8. Scaling on a home server

A single modest server (4 vCPU / 8 GB RAM) comfortably serves a school or several schools because requests are small JSON sync/radar calls. To get as many users as possible:

1. **Use Cloudflare R2 / S3 for blobs** so uploads don't hit the home uplink twice and future replicas share storage.
2. **Increase DB pool** (`Maximum Pool Size=100`) and Postgres `shared_buffers` (~25% RAM) + `effective_cache_size` (~60% RAM).
3. **Keep sync batches small** — mobile pushes incrementally; avoid full pulls by preserving the cursor.
4. **Add API replicas** behind Cloudflare Tunnel/load balancer when CPU-bound:
   - API is stateless (JWT + DB + blobs).
   - Run Hangfire server only on one replica (`Jobs:Server=false` on others, add config support) or split a worker container.
   - Rate limiting becomes per-replica; Cloudflare WAF handles global abuse limits.
5. **Put static web export on Cloudflare Pages** instead of the home server.
6. **Monitor p95 latency and error rate** via Cloudflare analytics + OTLP; scale before the box swaps.
7. **Home uplink**: Cloudflare caches static assets; API traffic is tiny. For photo-heavy use, R2 direct presigned URLs offload traffic entirely.

## 9. Release / upgrade runbook

```bash
cd /srv/iftiqad/app
./deploy/backup.sh
git pull --ff-only
docker compose -f deploy/docker-compose.prod.yml --env-file .env build api
docker compose -f deploy/docker-compose.prod.yml --env-file .env up -d api
curl -fsS https://api.yourdomain.com/health
```

Rollback: `git checkout <previous-tag>`, rebuild/up; restore DB dump only if a migration is incompatible (migrations are forward-only, so test in staging/branch first).

## 10. Alternatives considered

| Option | Verdict |
| --- | --- |
| Coolify / Dokploy on the host | Nice UI, but extra layer; Compose files here are transparent and easy to audit. You can deploy the same compose file from Coolify if you prefer. |
| Caddy/Nginx with router port-forward | Works if you have a public IP, but exposes home IP and needs port 80/443 open + dynamic DNS. Cloudflare Tunnel is safer. |
| Tailscale-only | Great for staff VPN, but installing VPN on every teacher's phone is friction; Cloudflare Tunnel + JWT is simpler. |
| Fly.io / Railway / VPS | If home internet/power is unreliable, a small VPS (2 vCPU/4 GB) with the same Docker image is an easy move. Keep PostGIS backups portable. |
