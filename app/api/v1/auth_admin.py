import hmac
from typing import cast
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import (
    RoleType,
    TokenPayload,
    create_access_token,
    get_current_user,
    hash_password,
    require_role,
    verify_password,
)
from app.repositories.analytics_repo import AnalyticsRepository
from app.schemas.api import (
    AdminFairnessResponse,
    ConsentUpdateRequest,
    LMSConfigOut,
    LMSConnectRequest,
    LoginRequest,
    LoginResponse,
    RegisterRequest,
    UserSessionOut,
)

router = APIRouter(tags=["auth-admin"])


@router.post("/auth/register", response_model=LoginResponse, status_code=status.HTTP_201_CREATED)
async def register_account(
    payload: RegisterRequest,
    db: AsyncSession = Depends(get_db),
) -> LoginResponse:
    """Create a new institution account with PBKDF2-hashed credentials and unticked consent."""
    settings = get_settings()
    repo = AnalyticsRepository(db)

    if payload.role == "Admin":
        if not settings.admin_signup_code or not hmac.compare_digest(
            payload.invite_code or "", settings.admin_signup_code
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Admin registration requires an institutional invite code.",
            )
    elif payload.role == "Teacher":
        if not settings.teacher_signup_code or not hmac.compare_digest(
            payload.invite_code or "", settings.teacher_signup_code
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Teacher registration requires an institutional invite code.",
            )

    existing = await repo.get_user_by_email(settings.institution_id, payload.email)
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    if payload.student_id is not None:
        existing_sid = await repo.get_user_by_student_id(settings.institution_id, payload.student_id)
        if existing_sid is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="That student_id is already assigned to another account.",
            )

    student_id = payload.student_id or (
        f"stu-{uuid4().hex[:8]}" if payload.role == "Student" else f"usr-{uuid4().hex[:8]}"
    )
    account = await repo.create_user_account(
        institution_id=settings.institution_id,
        email=payload.email,
        user_name=payload.user_name,
        role=payload.role,
        student_id=student_id,
        password_hash=hash_password(payload.password),
    )

    if payload.role == "Student":
        await repo.save_consent(
            settings.institution_id,
            ConsentUpdateRequest(
                student_id=account.student_id,
                compass_playback_checks=payload.compass_playback_checks,
                anonymous_class_map=payload.anonymous_class_map,
                optional_camera_cues=payload.optional_camera_cues,
            ),
        )

    session = await repo.create_user_session(
        institution_id=settings.institution_id,
        user_name=account.user_name,
        email=account.email,
        role=account.role,
    )
    role_literal = cast(RoleType, account.role)
    token = create_access_token(
        subject=account.student_id,
        role=role_literal,
        user_name=account.user_name,
        student_id=account.student_id,
        institution_id=settings.institution_id,
        session_id=session.id,
    )
    return LoginResponse(
        access_token=token,
        session_id=session.id,
        role=role_literal,
        user_name=account.user_name,
        student_id=account.student_id,
        email=account.email,
        institution_id=settings.institution_id,
    )


@router.post("/auth/login", response_model=LoginResponse)
async def login_account(
    payload: LoginRequest,
    db: AsyncSession = Depends(get_db),
) -> LoginResponse:
    """Authenticate an existing account (or seeded demo persona when DEMO_MODE is enabled)."""
    settings = get_settings()
    repo = AnalyticsRepository(db)

    account = await repo.get_user_by_email(settings.institution_id, payload.email)

    if payload.is_demo:
        if not settings.demo_mode:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="One-click demo sign-in is disabled when DEMO_MODE=false.",
            )
        if account is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Unknown demo persona.",
            )
        if payload.role is not None and payload.role != account.role:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Requested role does not match the demo account's assigned role.",
            )
    else:
        if account is None or not payload.password or not verify_password(payload.password, account.password_hash):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid email or password.",
            )

    if (
        account.role == "Student"
        and any(
            flag is not None
            for flag in (
                payload.compass_playback_checks,
                payload.anonymous_class_map,
                payload.optional_camera_cues,
            )
        )
    ):
        await repo.save_consent(
            settings.institution_id,
            ConsentUpdateRequest(
                student_id=account.student_id,
                compass_playback_checks=payload.compass_playback_checks,
                anonymous_class_map=payload.anonymous_class_map,
                optional_camera_cues=payload.optional_camera_cues,
            ),
        )

    session = await repo.create_user_session(
        institution_id=settings.institution_id,
        user_name=account.user_name,
        email=account.email,
        role=account.role,
    )
    role_literal = cast(RoleType, account.role)
    token = create_access_token(
        subject=account.student_id,
        role=role_literal,
        user_name=account.user_name,
        student_id=account.student_id,
        institution_id=settings.institution_id,
        session_id=session.id,
    )
    return LoginResponse(
        access_token=token,
        session_id=session.id,
        role=role_literal,
        user_name=account.user_name,
        student_id=account.student_id,
        email=account.email,
        institution_id=settings.institution_id,
    )


@router.post("/auth/logout")
async def logout_account(
    user: TokenPayload = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, bool]:
    """Revoke the active user's session immediately."""
    repo = AnalyticsRepository(db)
    await repo.end_user_session(user.institution_id, user.session_id)
    return {"logged_out": True}


@router.get("/admin/sessions", response_model=list[UserSessionOut])
async def list_sessions(
    user: TokenPayload = Depends(require_role("Admin")),
    db: AsyncSession = Depends(get_db),
) -> list[UserSessionOut]:
    """List active and historical user sessions for the institution (Admin only)."""
    repo = AnalyticsRepository(db)
    sessions = await repo.list_user_sessions(user.institution_id)
    return [UserSessionOut.model_validate(item) for item in sessions]


@router.delete("/admin/sessions/{session_id}", response_model=UserSessionOut)
async def terminate_session(
    session_id: str,
    user: TokenPayload = Depends(require_role("Admin")),
    db: AsyncSession = Depends(get_db),
) -> UserSessionOut:
    """Sign out / deactivate a session from Admin Studio (Admin only)."""
    repo = AnalyticsRepository(db)
    ended = await repo.end_user_session(user.institution_id, session_id)
    if ended is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Session not found.")
    return UserSessionOut.model_validate(ended)


@router.get("/admin/lms", response_model=LMSConfigOut | None)
async def get_lms_config(
    user: TokenPayload = Depends(require_role("Admin")),
    db: AsyncSession = Depends(get_db),
) -> LMSConfigOut | None:
    """Return persisted LTI 1.3 LMS configuration for the institution (Admin only)."""
    repo = AnalyticsRepository(db)
    config = await repo.get_lms_config(user.institution_id)
    return LMSConfigOut.model_validate(config) if config is not None else None


@router.post("/admin/lms/connect", response_model=LMSConfigOut)
async def connect_lms(
    payload: LMSConnectRequest,
    user: TokenPayload = Depends(require_role("Admin")),
    db: AsyncSession = Depends(get_db),
) -> LMSConfigOut:
    """Persist LTI 1.3 Moodle/Canvas integration configuration (Admin only)."""
    repo = AnalyticsRepository(db)
    config = await repo.upsert_lms_config(
        institution_id=user.institution_id,
        provider=payload.provider,
        endpoint_url=payload.endpoint_url,
        connected=payload.connected,
    )
    return LMSConfigOut.model_validate(config)


@router.get("/admin/fairness", response_model=AdminFairnessResponse)
async def get_admin_fairness(
    user: TokenPayload = Depends(require_role("Admin")),
    db: AsyncSession = Depends(get_db),
) -> AdminFairnessResponse:
    """Return live aggregate camera-off vs. camera-on fairness metrics (Admin only)."""
    repo = AnalyticsRepository(db)
    return await repo.get_admin_fairness(user.institution_id)
