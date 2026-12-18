from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from fastapi.sse import EventSourceResponse, ServerSentEvent
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
import app.core.database as db_module
from app.core.database import get_db
from app.core.security import TokenPayload, get_current_user, require_role
from app.models.domain import Course
from app.repositories.analytics_repo import AnalyticsRepository, lecture_to_out
from app.schemas.api import (
    ClassDashboardResponse,
    ExportFormat,
    JoinLectureRequest,
    JoinLectureResponse,
    LectureCreateRequest,
    LectureOut,
    PeerHintCreateRequest,
    PeerHintListResponse,
    PeerHintOut,
    PollBroadcastRequest,
    PollOut,
    PollRespondRequest,
    PollRespondResponse,
)
from app.services.realtime import event_publisher
from app.services.reports import export_dashboard_csv, export_dashboard_pdf

router = APIRouter(tags=["classroom-teacher"])


@router.get("/lectures", response_model=list[LectureOut])
async def list_lectures(
    user: TokenPayload = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> list[LectureOut]:
    """List lectures in the authenticated user's institution."""
    repo = AnalyticsRepository(db)
    return await repo.list_lectures(user.institution_id)


@router.get("/lectures/{lecture_id}", response_model=LectureOut)
async def get_lecture_details(
    lecture_id: str,
    user: TokenPayload = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> LectureOut:
    """Fetch metadata, chapters, and join code for a single lecture session."""
    repo = AnalyticsRepository(db)
    lecture = await repo.get_lecture(user.institution_id, lecture_id)
    if lecture is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lecture not found.")
    return lecture_to_out(lecture)


@router.post("/lectures", response_model=LectureOut, status_code=status.HTTP_201_CREATED)
async def create_lecture(
    payload: LectureCreateRequest,
    user: TokenPayload = Depends(require_role("Teacher", "Admin")),
    db: AsyncSession = Depends(get_db),
) -> LectureOut:
    """Create a new lecture session with a unique 6-character join code (Teacher/Admin)."""
    course = (
        await db.execute(
            select(Course).where(
                Course.institution_id == user.institution_id,
                Course.id == payload.course_id,
            )
        )
    ).scalar_one_or_none()
    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course not found in this institution.",
        )

    repo = AnalyticsRepository(db)
    return await repo.create_lecture(user.institution_id, payload)


@router.post("/lectures/join", response_model=JoinLectureResponse)
async def join_lecture(
    payload: JoinLectureRequest,
    user: TokenPayload = Depends(require_role("Student", "Teacher", "Admin")),
    db: AsyncSession = Depends(get_db),
) -> JoinLectureResponse:
    """Enroll the authenticated user into a lecture session via its 6-character join code."""
    repo = AnalyticsRepository(db)
    result = await repo.join_lecture_by_code(
        user.institution_id, user.student_id, payload.join_code
    )
    if result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No active lecture matched that join code.",
        )
    enrolled, lecture = result
    return JoinLectureResponse(enrolled=enrolled, lecture=lecture)


@router.get("/dashboard/class/{lecture_id}", response_model=ClassDashboardResponse)
async def get_class_dashboard(
    lecture_id: str,
    user: TokenPayload = Depends(require_role("Teacher", "Admin")),
    db: AsyncSession = Depends(get_db),
) -> ClassDashboardResponse:
    """Aggregated teacher dashboard enforcing server-side distinct-student k >= 5 masking."""
    repo = AnalyticsRepository(db)
    dashboard = await repo.get_class_dashboard(user.institution_id, lecture_id)
    if dashboard is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lecture not found.")
    return dashboard


@router.post("/polls/broadcast", response_model=PollOut, status_code=status.HTTP_201_CREATED)
async def broadcast_poll(
    payload: PollBroadcastRequest,
    user: TokenPayload = Depends(require_role("Teacher", "Admin")),
    db: AsyncSession = Depends(get_db),
) -> PollOut:
    """Persist and push a live 20-second check poll to lecture SSE subscribers."""
    repo = AnalyticsRepository(db)
    lecture = await repo.get_lecture(user.institution_id, payload.lecture_id)
    if lecture is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lecture not found.")

    poll = await repo.create_poll(user.institution_id, payload)
    await event_publisher.publish(
        topic=f"lecture:{user.institution_id}:{payload.lecture_id}",
        event_type="poll_broadcast",
        data=poll.model_dump(mode="json"),
    )
    return poll


@router.get("/polls/active", response_model=PollOut | None)
async def get_active_poll(
    lecture_id: str = Query(default="lec-cs204-12", max_length=64),
    user: TokenPayload = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PollOut | None:
    """Return the latest active poll for a lecture session."""
    repo = AnalyticsRepository(db)
    return await repo.get_active_poll(user.institution_id, lecture_id)


@router.post("/polls/{poll_id}/respond", response_model=PollRespondResponse, status_code=status.HTTP_201_CREATED)
async def respond_to_poll(
    poll_id: str,
    payload: PollRespondRequest,
    user: TokenPayload = Depends(require_role("Student", "Teacher", "Admin")),
    db: AsyncSession = Depends(get_db),
) -> PollRespondResponse:
    """Record a student response to an active poll."""
    if user.role == "Student" and payload.student_id != user.student_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Students may only submit poll answers for their own student_id.",
        )

    repo = AnalyticsRepository(db)
    saved = await repo.record_poll_response(user.institution_id, poll_id, payload)
    if saved is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Poll not found.")

    poll_obj, resp = saved
    await event_publisher.publish(
        topic=f"lecture:{user.institution_id}:{poll_obj.lecture_id}",
        event_type="poll_response",
        data={"lecture_id": poll_obj.lecture_id, "poll_id": poll_id},
    )

    return PollRespondResponse(
        poll_id=poll_id,
        student_id=resp.student_id,
        choice=resp.choice,
        confidence=resp.confidence,
    )


@router.get("/stream/lecture/{lecture_id}", response_class=EventSourceResponse)
async def stream_lecture_events(
    lecture_id: str,
    user: TokenPayload = Depends(get_current_user),
) -> AsyncIterator[ServerSentEvent]:
    """Native FastAPI SSE endpoint for live lecture updates (supports ?token= for EventSource)."""
    async with db_module.async_session_factory() as db:
        lecture = await AnalyticsRepository(db).get_lecture(user.institution_id, lecture_id)
    if lecture is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lecture not found.")

    yield ServerSentEvent(
        data={"lecture_id": lecture_id, "institution_id": user.institution_id},
        event="connected",
    )
    async for event in event_publisher.subscribe(f"lecture:{user.institution_id}:{lecture_id}"):
        yield ServerSentEvent(data=event.data, event=event.event_type)


@router.get("/reports/{lecture_id}/export")
async def export_lecture_report(
    lecture_id: str,
    format: ExportFormat = Query(default="csv"),
    user: TokenPayload = Depends(require_role("Teacher", "Admin")),
    db: AsyncSession = Depends(get_db),
) -> Response:
    """Export privacy-filtered class aggregate report as CSV or paginated PDF."""
    repo = AnalyticsRepository(db)
    dashboard = await repo.get_class_dashboard(user.institution_id, lecture_id)
    if dashboard is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lecture not found.")

    if format == "csv":
        content = await export_dashboard_csv(dashboard)
        return Response(
            content=content,
            media_type="text/csv; charset=utf-8",
            headers={
                "Content-Disposition": f'attachment; filename="engageai-{lecture_id}.csv"',
            },
        )

    pdf_bytes = await export_dashboard_pdf(dashboard)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="engageai-{lecture_id}.pdf"',
        },
    )


@router.get("/lectures/{lecture_id}/peer-hints", response_model=PeerHintListResponse)
async def get_peer_hints(
    lecture_id: str,
    chapter_index: int = Query(default=2, ge=0, le=50),
    user: TokenPayload = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> PeerHintListResponse:
    """Return anonymous peer hints only when distinct lost students >= k (5)."""
    repo = AnalyticsRepository(db)
    lecture = await repo.get_lecture(user.institution_id, lecture_id)
    if lecture is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lecture not found.")
    return await repo.list_peer_hints(user.institution_id, lecture_id, chapter_index)


@router.post(
    "/lectures/{lecture_id}/peer-hints",
    response_model=PeerHintOut,
    status_code=status.HTTP_201_CREATED,
)
async def submit_peer_hint(
    lecture_id: str,
    payload: PeerHintCreateRequest,
    user: TokenPayload = Depends(require_role("Student", "Teacher", "Admin")),
    db: AsyncSession = Depends(get_db),
) -> PeerHintOut:
    """Allow a confident learner to post an anonymous 1-sentence tip once k >= 5 peers need help."""
    repo = AnalyticsRepository(db)
    lecture = await repo.get_lecture(user.institution_id, lecture_id)
    if lecture is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lecture not found.")

    min_k = max(5, get_settings().min_privacy_group_size)
    lost_count = await repo.count_distinct_lost_students(
        user.institution_id, lecture_id, payload.chapter_index
    )
    if lost_count < min_k:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Peer hints unlock once at least {min_k} distinct students mark this concept lost.",
        )

    if user.role == "Student":
        confident = await repo.student_has_confident_check(
            user.institution_id, lecture_id, user.student_id
        )
        if not confident:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Complete a check with confidence >= 3 before sharing a peer hint.",
            )

    return await repo.create_peer_hint(
        institution_id=user.institution_id,
        lecture_id=lecture_id,
        student_id=user.student_id,
        req=payload,
    )
