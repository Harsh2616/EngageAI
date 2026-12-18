import json
from collections.abc import AsyncIterable

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from fastapi.sse import EventSourceResponse, ServerSentEvent
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.repositories.analytics_repo import AnalyticsRepository
from app.schemas.api import (
    ClassDashboardResponse,
    ExportFormat,
    LectureCreateRequest,
    LectureOut,
    PollBroadcastRequest,
    PollOut,
    PollRespondRequest,
    PollRespondResponse,
)
from app.services.realtime import event_publisher
from app.services.reports import export_dashboard_csv, export_dashboard_pdf

router = APIRouter()


@router.get("/lectures", response_model=list[LectureOut])
async def list_lectures(db: AsyncSession = Depends(get_db)) -> list[LectureOut]:
    """List lectures for Teacher Studio and Classroom."""
    repo = AnalyticsRepository(db)
    lectures = await repo.list_lectures()
    return [LectureOut.model_validate(item) for item in lectures]


@router.post("/lectures", response_model=LectureOut, status_code=status.HTTP_201_CREATED)
async def create_lecture(payload: LectureCreateRequest, db: AsyncSession = Depends(get_db)) -> LectureOut:
    """Create a new lecture session."""
    repo = AnalyticsRepository(db)
    lecture = await repo.create_lecture(payload)
    return LectureOut.model_validate(lecture)


@router.get("/dashboard/class/{lecture_id}", response_model=ClassDashboardResponse)
async def get_class_dashboard(lecture_id: str, db: AsyncSession = Depends(get_db)) -> ClassDashboardResponse:
    """Return Teacher Studio class dashboard with server-side k >= 5 masking."""
    repo = AnalyticsRepository(db)
    dashboard = await repo.get_class_dashboard(lecture_id)
    if dashboard is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lecture not found.")
    return dashboard


@router.post("/polls/broadcast", response_model=PollOut, status_code=status.HTTP_201_CREATED)
async def broadcast_poll(payload: PollBroadcastRequest, db: AsyncSession = Depends(get_db)) -> PollOut:
    """Broadcast a 20-second micro-check poll and notify lecture SSE subscribers."""
    repo = AnalyticsRepository(db)
    poll = await repo.create_poll(payload)
    poll_out = PollOut(
        id=poll.id,
        lecture_id=poll.lecture_id,
        question=poll.question,
        options=json.loads(poll.options_json),
        duration_seconds=poll.duration_seconds,
        active=poll.active,
        created_at=poll.created_at,
        expires_at=poll.expires_at,
    )
    await event_publisher.publish(
        topic=f"lecture:{payload.lecture_id}",
        event_type="poll_broadcast",
        data=poll_out.model_dump(mode="json"),
    )
    return poll_out


@router.get("/polls/active", response_model=PollOut | None)
async def get_active_poll(
    lecture_id: str = Query(default="lec-cs204-12"),
    db: AsyncSession = Depends(get_db),
) -> PollOut | None:
    """Return the active poll for a lecture if present."""
    repo = AnalyticsRepository(db)
    return await repo.get_active_poll(lecture_id)


@router.post("/polls/{poll_id}/respond", response_model=PollRespondResponse, status_code=status.HTTP_201_CREATED)
async def respond_to_poll(
    poll_id: str,
    payload: PollRespondRequest,
    db: AsyncSession = Depends(get_db),
) -> PollRespondResponse:
    """Record a student response to an active 20-second poll."""
    repo = AnalyticsRepository(db)
    response = await repo.record_poll_response(poll_id, payload)
    if response is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Poll not found.")
    return PollRespondResponse(
        poll_id=poll_id,
        student_id=payload.student_id,
        choice=payload.choice,
        confidence=payload.confidence,
    )


@router.get("/stream/lecture/{lecture_id}", response_class=EventSourceResponse)
async def stream_lecture_events(lecture_id: str) -> AsyncIterable[ServerSentEvent]:
    """Native FastAPI SSE endpoint streaming poll broadcasts and aggregate updates."""
    yield ServerSentEvent(event="connected", data={"lecture_id": lecture_id})
    async for evt in event_publisher.subscribe(f"lecture:{lecture_id}"):
        yield ServerSentEvent(event=evt.event_type, data=evt.data)


@router.get("/reports/{lecture_id}/export")
async def export_lecture_report(
    lecture_id: str,
    format: ExportFormat = Query(default="csv"),
    db: AsyncSession = Depends(get_db),
) -> Response:
    """Export aggregate-only CSV or ReportLab PDF summary off the event loop."""
    repo = AnalyticsRepository(db)
    dashboard = await repo.get_class_dashboard(lecture_id)
    if dashboard is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lecture not found.")

    if format == "pdf":
        content = await export_dashboard_pdf(dashboard)
        return Response(
            content=content,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="engageai-{lecture_id}-summary.pdf"'},
        )

    content = await export_dashboard_csv(dashboard)
    return Response(
        content=content,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="engageai-{lecture_id}-summary.csv"'},
    )
