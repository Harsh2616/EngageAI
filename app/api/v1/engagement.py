from typing import cast

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.security import TokenPayload, get_current_user, require_role
from app.repositories.analytics_repo import AnalyticsRepository, parse_chapters_json
from app.schemas.api import (
    ClassroomMode,
    CompassState,
    EngagementCorrectionRequest,
    EngagementCorrectionResponse,
    EngagementOverviewResponse,
    IngestWindowRequest,
    IngestWindowResponse,
    ResearchLabel,
    TeachBackEvaluateRequest,
    TeachBackEvaluateResponse,
)
from app.services.engagement_engine import evaluate_teach_back_rubric
from app.services.realtime import event_publisher

router = APIRouter(tags=["engagement"])


def _assert_student_owner_or_admin(user: TokenPayload, student_id: str) -> None:
    if user.role == "Admin":
        return
    if user.role == "Student" and user.student_id == student_id:
        return
    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Private student engagement data is restricted to the student owner and Admin.",
    )


@router.post("/ingest/window", response_model=IngestWindowResponse, status_code=status.HTTP_201_CREATED)
async def ingest_window(
    payload: IngestWindowRequest,
    user: TokenPayload = Depends(require_role("Student", "Teacher", "Admin")),
    db: AsyncSession = Depends(get_db),
) -> IngestWindowResponse:
    """Score and store a 10s multimodal telemetry window (never raw video frames)."""
    if user.role == "Student" and payload.student_id != user.student_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Students may only submit telemetry windows for their own student_id.",
        )

    repo = AnalyticsRepository(db)
    lecture = await repo.get_lecture(user.institution_id, payload.lecture_id)
    if lecture is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Target lecture session not found.",
        )

    window = await repo.record_engagement_window(user.institution_id, payload)

    await event_publisher.publish(
        topic=f"lecture:{user.institution_id}:{payload.lecture_id}",
        event_type="window_update",
        data={
            "lecture_id": payload.lecture_id,
            "chapter_index": payload.chapter_index,
            "i_am_lost": payload.i_am_lost,
        },
    )

    return IngestWindowResponse(
        window_id=window.id,
        student_id=window.student_id,
        lecture_id=window.lecture_id,
        chapter_index=window.chapter_index,
        concept_id=window.concept_id,
        mode=cast(ClassroomMode, window.mode),
        visual_contribution=window.visual_contribution,
        playback_contribution=window.playback_contribution,
        interaction_contribution=window.interaction_contribution,
        total_score=window.total_score,
        confidence=window.confidence,
        evidence_quality=window.evidence_quality,
        zero_camera_penalty=(not window.camera_active) or window.occluded_flag,
        confidence_tap=window.confidence_tap,
        teach_back_score=window.teach_back_score,
        recovered=window.recovered,
        video_position_sec=window.video_position_sec,
        compass_state=cast(CompassState, window.compass_state),
        research_label=cast(ResearchLabel, window.research_label),
        drop_risk_pct=window.drop_risk_pct,
        timestamp=window.timestamp,
    )


@router.get("/engagement/{student_id}", response_model=EngagementOverviewResponse)
async def get_student_engagement(
    student_id: str,
    lecture_id: str = Query(default="lec-cs204-12", max_length=64),
    user: TokenPayload = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> EngagementOverviewResponse:
    """Hydrate Student Companion and 3-Class Research View with honest empty-state handling."""
    _assert_student_owner_or_admin(user, student_id)
    repo = AnalyticsRepository(db)
    return await repo.get_student_overview(user.institution_id, student_id, lecture_id)


@router.post("/engagement/{student_id}/correct", response_model=EngagementCorrectionResponse)
async def correct_student_engagement(
    student_id: str,
    payload: EngagementCorrectionRequest,
    user: TokenPayload = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> EngagementCorrectionResponse:
    """Apply 'That's wrong' state correction or toggle 'Share my record'."""
    _assert_student_owner_or_admin(user, student_id)
    repo = AnalyticsRepository(db)
    updated = await repo.apply_student_correction(user.institution_id, student_id, payload)
    if updated is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No recent engagement window found for this student.",
        )
    return EngagementCorrectionResponse(
        student_id=updated.student_id,
        compass_state=cast(CompassState, updated.compass_state),
        shared_record=updated.shared_record,
        updated_at=updated.timestamp,
    )


@router.post("/teach-back/evaluate", response_model=TeachBackEvaluateResponse)
async def evaluate_teach_back(
    payload: TeachBackEvaluateRequest,
    user: TokenPayload = Depends(require_role("Student", "Teacher", "Admin")),
    db: AsyncSession = Depends(get_db),
) -> TeachBackEvaluateResponse:
    """Evaluate student's 2-line Teach-Back against concept rubric and persist depth level."""
    repo = AnalyticsRepository(db)
    lecture = await repo.get_lecture(user.institution_id, payload.lecture_id)
    if lecture is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Target lecture session not found.",
        )

    chapters = parse_chapters_json(lecture.chapters_json)
    chapter_title = (
        chapters[payload.chapter_index]
        if 0 <= payload.chapter_index < len(chapters)
        else None
    )
    score, depth_level, depth_label, matched_keywords, feedback = evaluate_teach_back_rubric(
        payload.explanation,
        concept_id=payload.concept_id,
        chapter_title=chapter_title,
    )
    await repo.save_teach_back_evaluation(
        institution_id=user.institution_id,
        student_id=user.student_id,
        lecture_id=payload.lecture_id,
        chapter_index=payload.chapter_index,
        concept_id=payload.concept_id,
        teach_back_score=score,
        depth_level=depth_level,
    )
    return TeachBackEvaluateResponse(
        teach_back_score=score,
        depth_level=depth_level,
        depth_label=depth_label,
        matched_keywords=matched_keywords,
        feedback=feedback,
    )
