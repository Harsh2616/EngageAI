import json
import logging
import time
import uuid
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select

from app.api.v1 import api_router
from app.core.config import get_settings
from app.core.database import Base, async_session_factory, engine
from app.models.domain import (
    ConsentPreference,
    Course,
    EngagementWindow,
    LMSConfig,
    LectureSession,
    RecapItem,
    UserSession,
)
from app.schemas.api import IngestWindowRequest
from app.services.engagement_engine import get_engagement_scorer

logger = logging.getLogger("engageai.api")
if not logger.handlers:
    handler = logging.StreamHandler()
    handler.setFormatter(logging.Formatter("%(message)s"))
    logger.addHandler(handler)
    logger.setLevel(logging.INFO)


async def seed_demo_data() -> None:
    """Populate initial demo courses, lectures, sessions, recap pack, and sample windows idempotently."""
    settings = get_settings()
    inst = settings.institution_id

    async with async_session_factory() as db:
        existing_course = await db.scalar(select(Course).limit(1))
        if existing_course is not None:
            return

        courses = [
            Course(
                id="course-cs204",
                institution_id=inst,
                code="CS-204",
                title="Linear Algebra",
                concepts_mastered=11,
                concepts_total=13,
                instructor_name="Dr. Kavita Rao",
            ),
            Course(
                id="course-cs301",
                institution_id=inst,
                code="CS-301",
                title="Algorithms",
                concepts_mastered=9,
                concepts_total=12,
                instructor_name="Dr. Kavita Rao",
            ),
            Course(
                id="course-ma108",
                institution_id=inst,
                code="MA-108",
                title="Probability",
                concepts_mastered=10,
                concepts_total=11,
                instructor_name="Dr. Kavita Rao",
            ),
        ]
        db.add_all(courses)
        await db.flush()

        lectures = [
            LectureSession(
                id="lec-cs204-12",
                institution_id=inst,
                course_id="course-cs204",
                title="Conditional Probability & Orthogonal Projections",
                mode="Live Class",
                instructor_name="Dr. Kavita Rao",
                participant_count=42,
                active=True,
            ),
            LectureSession(
                id="lec-cs204-11",
                institution_id=inst,
                course_id="course-cs204",
                title="Lec 11 · Eigenvalues (Live)",
                mode="Live Class",
                instructor_name="Dr. Kavita Rao",
                participant_count=40,
                active=False,
            ),
            LectureSession(
                id="lab-cs204-04",
                institution_id=inst,
                course_id="course-cs204",
                title="Lab 04 · Matrix Rank (Coding)",
                mode="Coding Lab",
                instructor_name="Dr. Kavita Rao",
                participant_count=38,
                active=False,
            ),
        ]
        db.add_all(lectures)
        await db.flush()

        sessions = [
            UserSession(
                id="sess-kavita",
                institution_id=inst,
                user_name="Dr. Kavita Rao",
                email="kavita.rao@university.edu",
                role="Teacher",
                active=True,
            ),
            UserSession(
                id="sess-aarav",
                institution_id=inst,
                user_name="Aarav Mehta",
                email="aarav.mehta@university.edu",
                role="Student",
                active=True,
            ),
            UserSession(
                id="sess-rohan",
                institution_id=inst,
                user_name="Rohan Verma",
                email="rohan.verma@university.edu",
                role="Student",
                active=True,
            ),
            UserSession(
                id="sess-meera",
                institution_id=inst,
                user_name="Meera Nair",
                email="meera.nair@university.edu",
                role="Student",
                active=True,
            ),
            UserSession(
                id="sess-neha",
                institution_id=inst,
                user_name="Neha Kulkarni",
                email="neha.kulkarni@university.edu",
                role="Admin",
                active=True,
            ),
        ]
        db.add_all(sessions)

        db.add(
            ConsentPreference(
                student_id="stu-aarav",
                institution_id=inst,
                compass_playback_checks=False,
                anonymous_class_map=False,
                optional_camera_cues=False,
                retention_days=30,
            )
        )

        recaps = [
            RecapItem(
                id="recap-1",
                institution_id=inst,
                lecture_id="lec-cs204-12",
                course_id="course-cs204",
                chapter_index=1,
                timestamp_label="08:24",
                title="Independent events",
                note="Two events are independent when knowing one happened doesn’t change the probability of the other.",
                flashcard_q="When are two events independent?",
                flashcard_a="When knowing that one event happened doesn’t change the probability of the other.",
            ),
            RecapItem(
                id="recap-2",
                institution_id=inst,
                lecture_id="lec-cs204-12",
                course_id="course-cs204",
                chapter_index=2,
                timestamp_label="14:32",
                title="Conditional probability",
                note="Once you know event B happened, only outcomes in B are possible.",
                flashcard_q="What changes when you condition on event B?",
                flashcard_a="Your set of possible outcomes shrinks to just the outcomes where B happened.",
            ),
            RecapItem(
                id="recap-3",
                institution_id=inst,
                lecture_id="lec-cs204-12",
                course_id="course-cs204",
                chapter_index=3,
                timestamp_label="18:06",
                title="Reading a tree diagram",
                note="Multiply probabilities along a branch; add paths reaching the same outcome.",
                flashcard_q="How do you combine branch probabilities along a path?",
                flashcard_a="Multiply probabilities along the branch and add parallel paths.",
            ),
        ]
        db.add_all(recaps)

        db.add(
            LMSConfig(
                id="lms-demo",
                institution_id=inst,
                provider="Moodle (LTI 1.3)",
                endpoint_url="https://lms.university.edu/lti",
                connected=False,
            )
        )

        scorer = get_engagement_scorer()
        # Seed 6 lost reports in chapter 2 (>=5 visible) and 3 in chapter 3 (<5 masked)
        seed_windows = [
            ("stu-aarav", 2, True, True, "Paused twice on green-marble clue"),
            ("stu-rohan", 2, True, True, "Choosing the smaller group"),
            ("stu-meera", 2, True, False, None),
            ("stu-ananya", 2, True, True, "Requested a hint before attempting quick check"),
            ("stu-kabir", 2, True, False, None),
            ("stu-divya", 2, True, False, None),
            ("stu-rohan", 3, True, False, None),
            ("stu-kabir", 3, True, False, None),
            ("stu-meera", 3, True, False, None),
        ]
        for idx, (stu_id, chapter_idx, lost_flag, support_flag, note) in enumerate(seed_windows):
            req = IngestWindowRequest(
                student_id=stu_id,
                lecture_id="lec-cs204-12",
                chapter_index=chapter_idx,
                mode="Live Class",
                visual_score=0.82 if not lost_flag else 0.45,
                playback_score=0.85 if not lost_flag else 0.40,
                interaction_score=0.84 if not lost_flag else 0.72,
                camera_active=not lost_flag,
                i_am_lost=lost_flag,
                consented_support=support_flag,
                support_note=note,
            )
            ev = scorer.score_window(req)
            db.add(
                EngagementWindow(
                    id=f"win-seed-{idx + 1}",
                    institution_id=inst,
                    student_id=req.student_id,
                    lecture_id=req.lecture_id,
                    chapter_index=req.chapter_index,
                    mode=req.mode,
                    visual_score=ev.visual_score,
                    playback_score=ev.playback_score,
                    interaction_score=ev.interaction_score,
                    visual_contribution=ev.visual_contribution,
                    playback_contribution=ev.playback_contribution,
                    interaction_contribution=ev.interaction_contribution,
                    total_score=ev.total_score,
                    confidence=ev.confidence,
                    camera_active=req.camera_active,
                    occluded_flag=False,
                    compass_state=ev.compass_state,
                    research_label=ev.research_label,
                    drop_risk_pct=ev.drop_risk_pct,
                    i_am_lost=req.i_am_lost,
                    consented_support=req.consented_support,
                    support_note=req.support_note,
                )
            )

        await db.commit()


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    """Initialize database schema, seed demo records, and dispose engine on shutdown."""
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    await seed_demo_data()
    try:
        yield
    finally:
        await engine.dispose()


def create_app() -> FastAPI:
    """FastAPI application factory."""
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def request_id_logging_middleware(request: Request, call_next) -> Response:  # type: ignore[no-untyped-def]
        request_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex
        start = time.perf_counter()
        response: Response = await call_next(request)
        duration_ms = round((time.perf_counter() - start) * 1000, 2)
        response.headers["X-Request-ID"] = request_id
        logger.info(
            json.dumps(
                {
                    "request_id": request_id,
                    "method": request.method,
                    "path": request.url.path,
                    "status_code": response.status_code,
                    "duration_ms": duration_ms,
                }
            )
        )
        return response

    app.include_router(api_router)
    return app


app = create_app()
