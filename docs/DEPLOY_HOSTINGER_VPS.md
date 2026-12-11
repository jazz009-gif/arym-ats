# ARYM ATS — Hostinger VPS production deploy runbook

Stack: **PostgreSQL 16 + Redis 7 + FastAPI backend (Python) + Celery worker +
Next.js 16 frontend (Node.js standalone)**. Backend production me PostgreSQL
ke bina boot hi nahi hota (`settings.validate()` fail-closed hai) — aur full
Alembic chain + 90-test suite Postgres par verified hai (10-Dec-2026, see
`docs/production/NODEJS_REWRITE_ASSESSMENT.md` ke saath numbers).

> Shared / managed-Node.js hosting par ye stack NAHI chalega (Python process
> + long requests + worker). Hostinger **VPS (KVM 2 ya usse upar)** lo —
> Ubuntu 24.04 LTS recommended.

## Server init (ek baar)

```bash
adduser arym && usermod -aG sudo arym
ufw allow OpenSSH && ufw allow 80,443/tcp && ufw enable
apt update && apt upgrade -y
```

## Path A — Docker Compose (recommended, kam steps)

```bash
# 1. Docker
curl -fsSL https://get.docker.com | sh

# 2. Code
mkdir -p /opt && cd /opt
git clone https://github.com/jazz009-gif/arym-ats.git && cd arym-ats

# 3. Secrets
cp .env.production.example .env.production   # EDIT: DB password, SECRET_KEY,
chmod 600 .env.production                    # SENSITIVE_DATA_KEY, CORS_ORIGINS, domain

# 4. Build + migrate + up
docker compose build
docker compose run --rm backend alembic upgrade head
docker compose up -d
docker compose ps            # sab healthy?
curl -s 127.0.0.1:8000/health/live && curl -sI 127.0.0.1:3000 | head -1
curl -s 127.0.0.1:3000/backend-proxy/health/ready   # "database":true aana chahiye
```

Frontend image backend ka address (`BACKEND_INTERNAL_URL=http://backend:8000`) **build
argument** ke roop mein leta hai — compose mein `build.args` ke neeche hai. Production
build mein proxy ka target build ke waqt hi fix ho jata hai; `docker compose up` ke waqt
yaad value env mein badalna kaam nahi karta. Target badla ho to `docker compose build`
dobara chalao. Upar wala `/backend-proxy/health/ready` check yahi confirm karta hai.

Nginx + TLS (frontend 3000, backend 8000 dono sirf 127.0.0.1 par exposed):

```bash
apt install -y nginx certbot python3-certbot-nginx
cp deploy/nginx-arym.conf /etc/nginx/sites-available/arym.conf
# domain edit karo: sed -i 's/ats.yourdomain.com/ATS-YOUR-DOMAIN/' /etc/nginx/sites-available/arym.conf
ln -s /etc/nginx/sites-available/arym.conf /etc/nginx/sites-enabled/
rm -f /etc/nginx/sites-enabled/default && nginx -t && systemctl reload nginx
certbot --nginx -d ats.yourdomain.com        # auto-renew timer apne aap
```

Updates: `git pull && docker compose build && docker compose run --rm backend alembic upgrade head && docker compose up -d`

## Path B — Bare metal (systemd + Node.js frontend + PM2 optional)

```bash
# DB + cache
apt install -y postgresql redis-server nginx
sudo -u postgres psql -c "CREATE USER arym WITH PASSWORD 'STRONG_PASSWORD';"
sudo -u postgres psql -c "CREATE DATABASE arym OWNER arym;"

# Backend (Python)
apt install -y python3.12-venv
cd /opt/arym/backend && python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
# secrets: /opt/arym/secrets/arym.env  (.env.production.example jaisa content,
#          DATABASE_URL=postgresql+psycopg://arym:STRONG_PASSWORD@127.0.0.1:5432/arym)
.venv/bin/alembic upgrade head

# Frontend (Node.js 22) — standalone build
curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt install -y nodejs
cd /opt/arym && NEXT_PUBLIC_API_BASE_URL=/backend-proxy npm ci && npm run build
# (backend 127.0.0.1:8000 par nahi hai to build ke saath BACKEND_INTERNAL_URL=<url>
#  bhi do — production build mein ye build ke waqt fix hota hai, run time par nahi)
mkdir -p /opt/arym/frontend && cp -r .next/standalone/* /opt/arym/frontend/
cp -r public /opt/arym/frontend/public && mkdir -p /opt/arym/frontend/.next
cp -r .next/static /opt/arym/frontend/.next/static
```

Processes (systemd — recommended):

```bash
cp deploy/arym-backend.service deploy/arym-worker.service deploy/arym-frontend.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now arym-backend arym-worker arym-frontend
systemctl status arym-backend --no-pager
```

Ya frontend ke liye PM2 (Node.js ecosystem, `deploy/ecosystem.config.js`):

```bash
npm i -g pm2 && cd /opt/arym/frontend && pm2 start ecosystem.config.js && pm2 save && pm2 startup
```

Nginx + TLS: Path A jaisa hi (`deploy/nginx-arym.conf`).

## Secrets generation

```bash
python3 -c "import secrets; print(secrets.token_urlsafe(48))"   # SECRET_KEY / webhook secrets
# SENSITIVE_DATA_KEY: 32+ chars — SSN/DOB encryption ka key material; kho gaya to data unreadable
```

## Backups (day 1 se, warna production-ready nahi)

```bash
# /etc/cron.d/arym-backup  — daily 03:15 IST
# 15 3 * * * arym sudo -u postgres pg_dump -Fc arym > /var/backups/arym/arym-$(date +\%F).dump
# purane dumps: 7 din rakho (find /var/backups/arym -mtime +7 -delete)
# Hostinger panel → VPS → Snapshots: weekly manual snapshot bhi le lo
# restore drill: pg_restore -d arym --clean /var/backups/arym/arym-YYYY-MM-DD.dump  (staging par test karo)
```

## Monitoring

- `GET /health/live` (process up) + `GET /health/ready` (DB ready) — uptime
  monitor me ready endpoint lagao (Hostinger panel monitor / Healthchecks.io).
- Logs: `journalctl -u arym-backend -f` (bare metal) / `docker compose logs -f backend`.
- Optional: SENTRY_DSN set karo — Sentry integration settings me already hai.

## Go-live checklist

- [ ] `.env.production` me real secrets (32+ chars), CORS_ORIGINS = exact domain, BILLING_SANDBOX decision (payments live karne se pehle PAYMENT_* + BILLING_SANDBOX=false)
- [ ] Alembic `upgrade head` production DB par chal chuka (single head `e8f4a2b6c9d1`)
- [ ] TLS active (https), HTTP→HTTPS redirect
- [ ] `/health/ready` 200 from internet
- [ ] Backup cron chal raha + ek restore drill staging par ho chuka
- [ ] pehli org/user: dev `seed_dev.py` production me MAT chalao — registration/auth flow se banao
- [ ] CI green (GitHub Actions postgres parity + lint — "Workflows" permission ke baad)

## Node.js backend sawal ka jawab

Frontend already Node.js hai (Next.js standalone + PM2/systemd). Backend ka
Node.js rewrite abhi recommended NAHI — full scope + numbers + phased option
`docs/production/NODEJS_REWRITE_ASSESSMENT.md` me hai.
