from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import TokenPayload, get_current_user
from app.repositories.analytics_repo import AnalyticsRepository
from app.schemas.api import ConsentOut, ConsentUpdateRequest, DeleteAllResponse

router = APIRouter(tags=["privacy-consent"])


def _assert_student_owner_or_admin(user: TokenPayload, student_id: str) -> None:
    if user.role == "Admin":
        return
    if user.role == "Student" and user.student_id == student_id:
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="You are not permitted to access or modify another student's privacy settings.",
    )


@router.get("/consent/{student_id}", response_model=ConsentOut)
async def get_student_consent(
    student_id: str,
    user: TokenPayload = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ConsentOut:
    """Fetch DPDP Act 2023 consent settings (side-effect-free on GET)."""
    _assert_student_owner_or_admin(user, student_id)
    repo = AnalyticsRepository(db)
    record = await repo.get_consent(user.institution_id, student_id)
    return ConsentOut.model_validate(record)


@router.post("/consent", response_model=ConsentOut)
async def update_student_consent(
    payload: ConsentUpdateRequest,
    user: TokenPayload = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> ConsentOut:
    """Save explicit opt-in consent flags and retention window."""
    _assert_student_owner_or_admin(user, payload.student_id)
    repo = AnalyticsRepository(db)
    record = await repo.save_consent(user.institution_id, payload)
    return ConsentOut.model_validate(record)


@router.delete("/privacy/delete-all/{student_id}", response_model=DeleteAllResponse)
async def delete_all_student_data(
    student_id: str,
    user: TokenPayload = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> DeleteAllResponse:
    """Cascade delete all windows, poll responses, enrollments, and consent settings."""
    _assert_student_owner_or_admin(user, student_id)
    repo = AnalyticsRepository(db)
    return await repo.delete_student_data(user.institution_id, student_id)
