import json
from functools import lru_cache
from typing import Annotated

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    """Typed application settings loaded from environment variables or .env."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "EngageAI API"
    app_version: str = "1.0.0"
    environment: str = "development"
    demo_mode: bool = True
    database_url: str = "sqlite+aiosqlite:///./engageai.db"
    allowed_origins: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: [
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            "http://localhost:8443",
            "http://127.0.0.1:8443",
        ]
    )
    jwt_secret: str = "engageai-dev-secret-change-in-prod"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 480
    min_privacy_group_size: int = Field(default=5, ge=5)
    institution_id: str = "inst-demo-01"
    engagement_scorer: str = "deterministic"
    admin_signup_code: str | None = None
    teacher_signup_code: str | None = None
    max_request_bytes: int = 1_048_576
    rate_limit_per_minute: int = 120

    from pydantic import model_validator as _model_validator

    @_model_validator(mode="after")
    def _validate_settings(self) -> "Settings":
        if self.environment not in {"development", "test", "production"}:
            raise ValueError("environment must be one of: development, test, production")
        if self.engagement_scorer not in {"deterministic", "ml_calibrated"}:
            raise ValueError("engagement_scorer must be 'deterministic' or 'ml_calibrated'")
        if self.environment == "production" and self.jwt_secret == "engageai-dev-secret-change-in-prod":
            raise ValueError("JWT_SECRET must be set to a strong secret in production.")
        return self

    del _model_validator

    @field_validator("allowed_origins", mode="before")
    @classmethod
    def parse_allowed_origins(cls, value: object) -> list[str]:
        if isinstance(value, str):
            stripped = value.strip()
            if stripped.startswith("["):
                parsed = json.loads(stripped)
                return [str(item).strip() for item in parsed if str(item).strip()]
            return [item.strip() for item in stripped.split(",") if item.strip()]
        if isinstance(value, list):
            return [str(item).strip() for item in value if str(item).strip()]
        return ["http://localhost:5173", "http://127.0.0.1:5173"]


@lru_cache
def get_settings() -> Settings:
    """Return cached Settings instance."""
    return Settings()
