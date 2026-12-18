from collections.abc import Callable
from datetime import UTC, datetime, timedelta
import hashlib
import hmac
import secrets
from typing import Literal

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt
from pydantic import BaseModel
from sqlalchemy import select

from app.core.config import get_settings
import app.core.database as db_module
from app.models.domain import UserSession

RoleType = Literal["Student", "Teacher", "Admin"]
_PBKDF2_ITERATIONS = 210_000
_bearer_scheme = HTTPBearer(auto_error=False)


class TokenPayload(BaseModel):
    """Decoded JWT claims attached to authenticated requests."""

    sub: str
    role: RoleType
    user_name: str
    student_id: str
    institution_id: str
    session_id: str
    exp: int
    iat: int


def hash_password(password: str) -> str:
    """Hash a plaintext password using PBKDF2-HMAC-SHA256 with a random salt."""
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        _PBKDF2_ITERATIONS,
    )
    return f"pbkdf2_sha256${_PBKDF2_ITERATIONS}${salt.hex()}${digest.hex()}"


def verify_password(password: str, password_hash: str) -> bool:
    """Verify a plaintext password against a stored PBKDF2-HMAC-SHA256 hash."""
    try:
        scheme, iterations_str, salt_hex, expected_hex = password_hash.split("$", 3)
        if scheme != "pbkdf2_sha256":
            return False
        iterations = int(iterations_str)
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(expected_hex)
    except (ValueError, TypeError):
        return False

    candidate = hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        iterations,
    )
    return hmac.compare_digest(candidate, expected)


def create_access_token(
    *,
    subject: str,
    role: RoleType,
    user_name: str,
    student_id: str,
    institution_id: str,
    session_id: str,
) -> str:
    """Mint a signed HS256 JWT token for the active demo or registered user session."""
    settings = get_settings()
    now = datetime.now(UTC)
    exp = now + timedelta(minutes=settings.jwt_expire_minutes)
    payload = {
        "sub": subject,
        "role": role,
        "user_name": user_name,
        "student_id": student_id,
        "institution_id": institution_id,
        "session_id": session_id,
        "iat": int(now.timestamp()),
        "exp": int(exp.timestamp()),
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def decode_access_token(token: str) -> TokenPayload:
    """Validate and decode a bearer token into TokenPayload."""
    settings = get_settings()
    try:
        decoded = jwt.decode(
            token,
            settings.jwt_secret,
            algorithms=[settings.jwt_algorithm],
        )
        return TokenPayload(**decoded)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired authentication token.",
        ) from exc


def _extract_raw_token(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None,
) -> str | None:
    if credentials is not None and credentials.credentials:
        return credentials.credentials
    query_token = request.query_params.get("token")
    if query_token:
        return query_token.strip()
    return None


async def _ensure_session_active(payload: TokenPayload) -> TokenPayload:
    """Verify the JWT's session_id is still active (rejects Admin-revoked or logged-out tokens)."""
    async with db_module.async_session_factory() as db:
        stmt = select(UserSession.active).where(
            UserSession.institution_id == payload.institution_id,
            UserSession.id == payload.session_id,
        )
        is_active = (await db.execute(stmt)).scalar_one_or_none()
    if is_active is not True:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session has expired or been signed out.",
        )
    return payload


async def get_optional_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
) -> TokenPayload | None:
    """Return TokenPayload if a valid active session token is present, otherwise None."""
    raw = _extract_raw_token(request, credentials)
    if not raw:
        return None
    payload = decode_access_token(raw)
    return await _ensure_session_active(payload)


async def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer_scheme),
) -> TokenPayload:
    """Require an authenticated, non-revoked bearer or ?token= JWT session."""
    raw = _extract_raw_token(request, credentials)
    if not raw:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )
    payload = decode_access_token(raw)
    return await _ensure_session_active(payload)


def require_role(*allowed_roles: RoleType) -> Callable[..., TokenPayload]:
    """Build a FastAPI dependency that restricts access to specific roles."""

    async def _guard(user: TokenPayload = Depends(get_current_user)) -> TokenPayload:
        if user.role not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Role '{user.role}' is not permitted for this operation.",
            )
        return user

    return _guard
