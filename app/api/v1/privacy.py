from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.repositories.analytics_repo import AnalyticsRepository
from app.schemas.api import ConsentOut, ConsentUpdateRequest, DeleteAllResponse

router = APIRouter()


@router.get("/consent/{student_id}", response_model=ConsentOut)
async def get_consent(student_id: str, db: AsyncSession = Depends(get_db)) -> ConsentOut:
    """Fetch first-run consent flags and retention window (all unticked by default)."""
    repo = AnalyticsRepository(db)
    record = await repo.get_consent(student_id)
    return ConsentOut.model_validate(record)


@router.post("/consent", response_model=ConsentOut)
async def update_consent(payload: ConsentUpdateRequest, db: AsyncSession = Depends(get_db)) -> ConsentOut:
    """Persist student privacy preferences and retention days."""
    repo = AnalyticsRepository(db)
    record = await repo.save_consent(payload)
    return ConsentOut.model_validate(record)


@router.delete("/privacy/delete-all/{student_id}", response_model=DeleteAllResponse)
async def delete_all_student_data(student_id: str, db: AsyncSession = Depends(get_db)) -> DeleteAllResponse:
    """Cascade delete all engagement windows, poll responses, and consent records for a student."""
    repo = AnalyticsRepository(db)
    return await repo.delete_student_data(student_id)
