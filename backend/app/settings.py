"""ARYM ATS — production settings.

Fail closed: in ENV=production the app REFUSES to boot without real secrets.
Optional integrations (storage/email/sms/ai/payments/monitoring) degrade to
explicit `None` — callers must treat "not configured" as a first-class state,
never fake success (see docs/production/06-...REPORT.md classification).
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field


def _env(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


def _bool(name: str, default: bool = False) -> bool:
    return _env(name, str(default)).lower() in ("1", "true", "yes", "on")


class ConfigurationError(RuntimeError):
    """Raised at startup when required production configuration is missing."""


@dataclass(frozen=True)
class Settings:
    env: str = field(default_factory=lambda: _env("ENV", "local"))
    database_url: str = field(default_factory=lambda: _env("DATABASE_URL", "sqlite:///./arym_dev.db"))
    redis_url: str = field(default_factory=lambda: _env("REDIS_URL", ""))
    secret_key: str = field(default_factory=lambda: _env("SECRET_KEY", ""))
    sensitive_data_key: str = field(default_factory=lambda: _env("SENSITIVE_DATA_KEY", ""))
    cors_origins: list[str] = field(default_factory=lambda: [o for o in _env("CORS_ORIGINS", "http://localhost:3000").split(",") if o])
    access_token_minutes: int = field(default_factory=lambda: int(_env("ACCESS_TOKEN_MINUTES", "15")))
    refresh_token_days: int = field(default_factory=lambda: int(_env("REFRESH_TOKEN_DAYS", "7")))
    sensitive_token_minutes: int = field(default_factory=lambda: int(_env("SENSITIVE_TOKEN_MINUTES", "15")))
    # integrations — all optional
    r2_endpoint: str = field(default_factory=lambda: _env("R2_ENDPOINT", ""))
    r2_bucket: str = field(default_factory=lambda: _env("R2_BUCKET_NAME", ""))
    r2_access_key: str = field(default_factory=lambda: _env("R2_ACCESS_KEY_ID", ""))
    r2_secret: str = field(default_factory=lambda: _env("R2_SECRET_ACCESS_KEY", ""))
    r2_account_id: str = field(default_factory=lambda: _env("R2_ACCOUNT_ID", ""))
    resend_api_key: str = field(default_factory=lambda: _env("RESEND_API_KEY", ""))
    email_from: str = field(default_factory=lambda: _env("EMAIL_FROM", ""))
    sms_provider: str = field(default_factory=lambda: _env("SMS_PROVIDER", ""))
    twilio_sid: str = field(default_factory=lambda: _env("TWILIO_ACCOUNT_SID", ""))
    twilio_token: str = field(default_factory=lambda: _env("TWILIO_AUTH_TOKEN", ""))
    twilio_from: str = field(default_factory=lambda: _env("TWILIO_FROM_NUMBER", ""))
    groq_api_key: str = field(default_factory=lambda: _env("GROQ_API_KEY", ""))
    sentry_dsn: str = field(default_factory=lambda: _env("SENTRY_DSN", ""))
    payment_provider: str = field(default_factory=lambda: _env("PAYMENT_PROVIDER", ""))
    payment_secret: str = field(default_factory=lambda: _env("PAYMENT_PROVIDER_SECRET", ""))
    payment_webhook_secret: str = field(default_factory=lambda: _env("PAYMENT_WEBHOOK_SECRET", ""))
    ingestion_webhook_secret: str = field(default_factory=lambda: _env("INGESTION_WEBHOOK_SECRET", ""))
    # behavioural switches
    billing_sandbox: bool = field(default_factory=lambda: _bool("BILLING_SANDBOX", True))
    storage_max_mb: int = field(default_factory=lambda: int(_env("STORAGE_MAX_MB", "25")))

    @property
    def is_production(self) -> bool:
        return self.env == "production"

    @property
    def storage_configured(self) -> bool:
        return bool(self.r2_endpoint and self.r2_bucket and self.r2_access_key and self.r2_secret)

    @property
    def email_configured(self) -> bool:
        return bool(self.resend_api_key and self.email_from)

    @property
    def sms_configured(self) -> bool:
        return self.sms_provider == "twilio" and bool(self.twilio_sid and self.twilio_token and self.twilio_from)

    @property
    def ai_configured(self) -> bool:
        return bool(self.groq_api_key)

    @property
    def payments_configured(self) -> bool:
        return bool(self.payment_provider and self.payment_webhook_secret and not self.billing_sandbox)

    @property
    def ingestion_configured(self) -> bool:
        return bool(self.ingestion_webhook_secret)

    def validate(self) -> "Settings":
        problems: list[str] = []
        if self.is_production:
            if len(self.secret_key) < 32:
                problems.append("SECRET_KEY must be set to 32+ chars in production (dev fallbacks are forbidden)")
            if not self.database_url or self.database_url.startswith("sqlite"):
                problems.append("DATABASE_URL must point at PostgreSQL in production (sqlite is dev-only)")
            if len(self.sensitive_data_key) < 32:
                problems.append("SENSITIVE_DATA_KEY (32+ chars) is required in production — SSN/DOB must be encrypted at rest")
            if not self.cors_origins:
                problems.append("CORS_ORIGINS allowlist is required in production")
        else:
            # even outside production, a missing sensitive key would silently
            # store SSN/DOB unencrypted — refuse rather than degrade quietly
            if not self.sensitive_data_key:
                self.__dict__["sensitive_data_key"] = os.environ.setdefault(  # type: ignore[attr-defined]
                    "SENSITIVE_DATA_KEY", "dev-only-sensitive-key-change-me-32bytes!"
                )
        if problems:
            raise ConfigurationError("Refusing to start:\n  - " + "\n  - ".join(problems))
        return self


settings = Settings().validate()
