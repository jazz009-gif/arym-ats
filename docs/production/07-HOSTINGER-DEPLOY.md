# Phase 13a — Hostinger KVM 2 Deployment Guide (staging → production)

> Nothing here deploys without the owner running the commands. Every secret lives
> only in the VPS `.env` / secret manager — never in git, never in chat.

## 0. Prerequisites (owner accounts — see 05-ACCOUNT-SETUP-CHECKLIST.md)

- [ ] GitHub repo pushed (CI green on Actions tab)
- [ ] Supabase project created (region = closest to customers, e.g. US East)
- [ ] Cloudflare R2 bucket (private) + S3-compatible API token
- [ ] Domain on Cloudflare DNS
- [ ] Hostinger KVM 2 VPS (Ubuntu 24.04 LTS), IP noted

## 1. VPS setup (one-time)

```bash
ssh root@<VPS_IP>
apt update && apt upgrade -y
# Docker + compose plugin
curl -fsSL https://get.docker.com | sh
# non-root user
adduser arym && usermod -aG docker arym
# firewall
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw --force enable
```

## 2. Get the code

```bash
su - arym
git clone https://github.com/<you>/arym-ats.git /opt/arym
cd /opt/arym
```

## 3. Configure secrets (on the VPS only)

```bash
cp .env.example .env
nano .env   # fill everything; generate keys below
```

Generate the two required keys:

```bash
openssl rand -hex 32   # → SECRET_KEY
openssl rand -hex 32   # → SENSITIVE_DATA_KEY (SSN/DOB AES-GCM)
```

Key values:

| Var | Staging | Production |
|---|---|---|
| ENV | `staging` | `production` |
| DATABASE_URL | Supabase **staging** project (pooler URL) | Supabase **prod** project (pooler URL) |
| REDIS_URL | `redis://redis:6379/0` | same |
| CORS_ORIGINS | `https://staging-app.yourats.com` | `https://app.yourats.com,https://admin.yourats.com` |
| NEXT_PUBLIC_API_BASE_URL | `https://staging-api.yourats.com` | `https://api.yourats.com` |
| BILLING_SANDBOX | `true` | `false` only after Stripe live keys |

> Supabase connection: use the **Session pooler** host (`...pooler.supabase.com:5432`)
> — the direct IPv6-only address is not reachable from many VPS providers.

## 4. DNS (Cloudflare)

| Host | Type | Value | Proxy |
|---|---|---|---|
| `app.yourats.com` | A | VPS IP | **DNS only** (grey cloud) first — Caddy needs Let's Encrypt on 80/443 |
| `admin.yourats.com` | A | VPS IP | DNS only |
| `api.yourats.com` | A | VPS IP | DNS only |

(Later you can switch to proxied + Caddy DNS-01 challenge; start simple.)

## 5. Deploy — STAGING

```bash
cd /opt/arym
docker compose build
docker compose run --rm api alembic upgrade head      # migrations once
docker compose up -d
docker compose ps                                     # all healthy
curl -s localhost/health/live && curl -s localhost/health/ready
```

`/health/ready` must show `"checks":{"database":true,...}` before anything else.
Redis shows `true` once REDIS_URL is set and the container is up.

## 6. Deploy — PRODUCTION

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml build
docker compose -f docker-compose.yml -f docker-compose.prod.yml run --rm api alembic upgrade head
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```

Caddy obtains certificates automatically (check `docker compose logs caddy`).

## 7. First Platform Owner (server-side only)

```bash
docker compose run -it api python -m app.bootstrap_platform_owner --email owner@yourats.com
```

Follow the interactive password prompt; enroll MFA on first login (pyotp).

## 8. Nightly backups

```bash
crontab -e
# add:
15 3 * * * cd /opt/arym && docker compose run --rm -T api python scripts/backup_db_to_r2.py >> /var/log/arym-backup.log 2>&1
```

Verify after the first run: R2 bucket → `arym-backups/<date>.sql.gz`.
**Test a restore once into the staging DB** before trusting it:

```bash
docker compose run --rm api python scripts/restore_db_from_r2.py            # dry run, shows latest
docker compose run --rm api python scripts/restore_db_from_r2.py --key arym-backups/<file> --yes   # real
```

## 9. Updates (new code)

```bash
cd /opt/arym && git pull --ff-only
docker compose -f docker-compose.yml -f docker-compose.prod.yml build
docker compose -f docker-compose.yml -f docker-compose.prod.yml run --rm api alembic upgrade head
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d
```

Rollback: `git checkout <previous-tag>` → rebuild → migrate down if needed
(see 04-RUNBOOK.md rollback section).

## 10. Troubleshooting

```bash
docker compose logs -f api          # backend
docker compose logs -f worker       # celery
docker compose logs -f caddy        # TLS/proxy
docker compose run --rm api python -c "from app.settings import settings; print(settings.env)"
```

Fail-closed boot errors (ConfigurationError) mean the `.env` core block is wrong —
the app is refusing to start **by design**.
