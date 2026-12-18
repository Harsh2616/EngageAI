import re

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import create_access_token
from app.repositories.analytics_repo import AnalyticsRepository
from app.schemas.api import (
    ConsentUpdateRequest,
    LMSConfigOut,
    LMSConnectRequest,
    LoginRequest,
    LoginResponse,
    UserSessionOut,
)

router = APIRouter()


def _derive_student_id(email: str, explicit_id: str | None) -> str:
    if explicit_id:
        return explicit_id
    slug = re.sub(r"[^a-z0-9]+", "-", email.lower().split("@")[0]).strip("-")
    return f"stu-{slug or 'demo'}"


@router.post("/auth/login", response_model=LoginResponse)
async def login(payload: LoginRequest, db: AsyncSession = Depends(get_db)) -> LoginResponse:
    """Issue a stateless JWT and optionally store first-run consent flags."""
    settings = get_settings()
    repo = AnalyticsRepository(db)
    user_name = payload.user_name or payload.email.split("@")[0].replace(".", " ").title()
    student_id = _derive_student_id(payload.email, payload.student_id)

    session = await repo.create_user_session(
        user_name=user_name,
        email=payload.email,
        role=payload.role,
    )
    if payload.role == "Student":
        await repo.save_consent(
            ConsentUpdateRequest(
                student_id=student_id,
                compass_playback_checks=payload.compass_playback_checks,
                anonymous_class_map=payload.anonymous_class_map,
                optional_camera_cues=payload.optional_camera_cues,
                retention_days=30,
            )
        )

    token = create_access_token(
        subject=student_id,
        role=payload.role,
        institution_id=settings.institution_id,
    )
    return LoginResponse(
        access_token=token,
        session_id=session.id,
        role=payload.role,
        user_name=user_name,
        student_id=student_id,
        institution_id=settings.institution_id,
    )


@router.get("/admin/sessions", response_model=list[UserSessionOut])
async def list_sessions(db: AsyncSession = Depends(get_db)) -> list[UserSessionOut]:
    """List institutional sessions without video or private learning notes."""
    repo = AnalyticsRepository(db)
    sessions = await repo.list_user_sessions()
    return [UserSessionOut.model_validate(item) for item in sessions]


@router.delete("/admin/sessions/{session_id}", response_model=UserSessionOut)
async def sign_out_session(session_id: str, db: AsyncSession = Depends(get_db)) -> UserSessionOut:
    """Mark an active user session as signed out."""
    repo = AnalyticsRepository(db)
    session = await repo.end_user_session(session_id)
    if session is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found.")
    return UserSessionOut.model_validate(session)


@router.post("/admin/lms/connect", response_model=LMSConfigOut)
async def connect_lms(payload: LMSConnectRequest, db: AsyncSession = Depends(get_db)) -> LMSConfigOut:
    """Save or toggle LTI 1.3 LMS configuration for the institution."""
    repo = AnalyticsRepository(db)
    record = await repo.upsert_lms_config(payload)
    return LMSConfigOut.model_validate(record)
