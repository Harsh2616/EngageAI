from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.repositories.analytics_repo import AnalyticsRepository
from app.schemas.api import (
    CompassState,
    EngagementCorrectionRequest,
    EngagementCorrectionResponse,
    EngagementOverviewResponse,
    IngestWindowRequest,
    IngestWindowResponse,
    ResearchLabel,
)
from app.services.engagement_engine import (
    E1_E5_BENCHMARKS,
    STORED_10S_FIELDS,
    get_engagement_scorer,
    mode_to_effort_understanding,
)
from app.services.realtime import event_publisher

router = APIRouter()


@router.post("/ingest/window", response_model=IngestWindowResponse, status_code=status.HTTP_201_CREATED)
async def ingest_window(
    payload: IngestWindowRequest,
    db: AsyncSession = Depends(get_db),
) -> IngestWindowResponse:
    """Score and store a 10-second multimodal window, then broadcast aggregate lecture update."""
    scorer = get_engagement_scorer()
    evaluation = scorer.score_window(payload)
    repo = AnalyticsRepository(db)
    record = await repo.record_engagement_window(payload, evaluation)

    await event_publisher.publish(
        topic=f"lecture:{payload.lecture_id}",
        event_type="window_ingested",
        data={
            "lecture_id": payload.lecture_id,
            "chapter_index": payload.chapter_index,
            "mode": payload.mode,
            "i_am_lost": payload.i_am_lost,
        },
    )

    return IngestWindowResponse(
        window_id=record.id,
        student_id=record.student_id,
        lecture_id=record.lecture_id,
        mode=payload.mode,
        timestamp=record.timestamp,
        visual_score=evaluation.visual_score,
        playback_score=evaluation.playback_score,
        interaction_score=evaluation.interaction_score,
        visual_contribution=evaluation.visual_contribution,
        playback_contribution=evaluation.playback_contribution,
        interaction_contribution=evaluation.interaction_contribution,
        total_score=evaluation.total_score,
        confidence=evaluation.confidence,
        camera_active=record.camera_active,
        occluded_flag=record.occluded_flag,
        compass_state=evaluation.compass_state,
        research_label=evaluation.research_label,
        drop_risk_pct=evaluation.drop_risk_pct,
        drop_risk_label=evaluation.drop_risk_label,
        zero_camera_penalty=evaluation.zero_camera_penalty,
    )


@router.get("/engagement/{student_id}", response_model=EngagementOverviewResponse)
async def get_engagement(student_id: str, db: AsyncSession = Depends(get_db)) -> EngagementOverviewResponse:
    """Return Compass state, 3-Class Research View, cross-course mastery, Recap Pack, and E1-E5 metadata."""
    repo = AnalyticsRepository(db)
    latest = await repo.get_latest_student_window(student_id)
    courses = await repo.list_courses_mastery()
    recap_pack = await repo.list_recap_items()

    if latest is None:
        compass_state: CompassState = "On Track"
        research_label: ResearchLabel = "Highly Engaged"
        total_score = 0.84
        drop_risk_pct = 11
        confidence = 64
        shared_record = False
        receipt = {
            "collected": "Nothing was captured from you yet. Telemetry stays off until you opt in.",
            "inferred": f"Baseline sample: {compass_state}. Not a grade or measure of ability.",
            "visibility": "Only you in this session. Sharing is off by default.",
        }
    else:
        compass_state = latest.compass_state  # type: ignore[assignment]
        research_label = latest.research_label  # type: ignore[assignment]
        total_score = round(latest.total_score, 4)
        drop_risk_pct = latest.drop_risk_pct
        confidence = latest.confidence
        shared_record = latest.shared_record
        receipt = {
            "collected": f"10s {latest.mode} telemetry window (zero webcam frames stored).",
            "inferred": f"{compass_state} ({research_label}, score {total_score:.2f}). Not a grade.",
            "visibility": "Shared preview active." if shared_record else "Only you.",
        }

    effort, understanding = mode_to_effort_understanding(compass_state, total_score)
    risk_band = "Low" if drop_risk_pct <= 24 else "Medium" if drop_risk_pct <= 49 else "High"

    return EngagementOverviewResponse(
        student_id=student_id,
        compass_state=compass_state,
        effort=effort,
        understanding=understanding,
        research_label=research_label,
        continuous_score=total_score,
        drop_risk_pct=drop_risk_pct,
        drop_risk_label=f"{drop_risk_pct}% · {risk_band}",
        confidence=confidence,
        shared_record=shared_record,
        courses=courses,
        recap_pack=recap_pack,
        session_receipt=receipt,
        e1_e5_ladder=E1_E5_BENCHMARKS,
        benchmark_note="Calibrated on DAiSEE & OULAD reference splits; live demo uses synthetic/on-device prototype signals.",
        stored_10s_fields=STORED_10S_FIELDS,
    )


@router.post("/engagement/{student_id}/correct", response_model=EngagementCorrectionResponse)
async def correct_engagement(
    student_id: str,
    payload: EngagementCorrectionRequest,
    db: AsyncSession = Depends(get_db),
) -> EngagementCorrectionResponse:
    """Apply student 'That's wrong' override and/or 'Share my record' toggle."""
    repo = AnalyticsRepository(db)
    updated = await repo.apply_student_correction(student_id, payload)
    if updated is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No engagement window found for student to update.",
        )
    return EngagementCorrectionResponse(
        student_id=student_id,
        compass_state=updated.compass_state,  # type: ignore[arg-type]
        shared_record=updated.shared_record,
        preview_notice=(
            "Sharing is enabled for advisor/recap preview."
            if updated.shared_record
            else "Sharing is off; your record stays private."
        ),
    )
