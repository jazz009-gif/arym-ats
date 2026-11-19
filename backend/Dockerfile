# ARYM backend — FastAPI + Celery worker image (Python 3.12, matches CI)
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /srv/arym

# pg_dump/psql for the backup/restore scripts (scripts/backup_db_to_r2.py)
RUN apt-get update \
 && apt-get install -y --no-install-recommends postgresql-client \
 && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY alembic.ini ./
COPY alembic ./alembic
COPY app ./app
COPY tests ./tests
COPY scripts ./scripts

RUN useradd -m arym && chown -R arym:arym /srv/arym
USER arym

EXPOSE 8000

# NOTE: migrations are NOT auto-run here — run once before scale-up:
#   docker compose run --rm api alembic upgrade head
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
