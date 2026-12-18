from collections import defaultdict, deque
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
import json
import logging
import time
from uuid import uuid4

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import func, select

from app.api.v1 import auth_admin, classroom, engagement, health, privacy
from app.core.config import get_settings
from app.core.database import Base, async_session_factory, engine
from app.core.security import hash_password
from app.models.domain import (
    ConsentPreference,
    Course,
    CourseEnrollment,
    EngagementWindow,
    LMSConfig,
    LectureSession,
    RecapItem,
    UserAccount,
    UserSession,
)

logger = logging.getLogger("engageai.api")

# In-memory sliding-window timestamps keyed by (client_ip, route_bucket)
_RATE_LIMIT_BUCKETS: dict[tuple[str, str], deque[float]] = defaultdict(deque)


async def seed_demo_data() -> None:
    """Populate idempotent institution-scoped demo accounts, courses, lectures, and anonymized windows."""
    settings = get_settings()
    inst = settings.institution_id

    async with async_session_factory() as db:
        existing_accounts = (
            await db.execute(select(func.count(UserAccount.id)).where(UserAccount.institution_id == inst))
        ).scalar_one()
        if existing_accounts == 0:
            demo_hash = hash_password("engageai-demo-2026")
            now = datetime.now(UTC)
            db.add_all(
                [
                    UserAccount(
                        id="usr-aarav",
                        institution_id=inst,
                        email="aarav@engageai.edu",
                        user_name="Aarav Mehta",
                        role="Student",
                        student_id="stu-aarav",
                        password_hash=demo_hash,
                        created_at=now,
                    ),
                    UserAccount(
                        id="usr-kavita",
                        institution_id=inst,
                        email="kavita@engageai.edu",
                        user_name="Dr. Kavita Rao",
                        role="Teacher",
                        student_id="tch-kavita",
                        password_hash=demo_hash,
                        created_at=now,
                    ),
                    UserAccount(
                        id="usr-neha",
                        institution_id=inst,
                        email="neha@engageai.edu",
                        user_name="Neha Kulkarni",
                        role="Admin",
                        student_id="adm-neha",
                        password_hash=demo_hash,
                        created_at=now,
                    ),
                ]
            )
            await db.flush()

        existing_courses = (
            await db.execute(select(func.count(Course.id)).where(Course.institution_id == inst))
        ).scalar_one()
        if existing_courses > 0:
            await db.commit()
            return

        now = datetime.now(UTC)
        courses = [
            Course(
                id="course-cs204",
                institution_id=inst,
                code="CS-204",
                title="Linear Algebra",
                concepts_mastered=14,
                concepts_total=18,
                instructor_name="Dr. Kavita Rao",
            ),
            Course(
                id="course-cs301",
                institution_id=inst,
                code="CS-301",
                title="Algorithms",
                concepts_mastered=11,
                concepts_total=16,
                instructor_name="Dr. Rohan Nair",
            ),
            Course(
                id="course-ma108",
                institution_id=inst,
                code="MA-108",
                title="Probability",
                concepts_mastered=12,
                concepts_total=14,
                instructor_name="Dr. Kavita Rao",
            ),
        ]
        db.add_all(courses)
        await db.flush()

        default_chapters = json.dumps(
            [
                "Setup & intuition",
                "Worked marble setup",
                "Conditional probability",
                "Reading a tree diagram",
                "Quick recap & practice",
            ]
        )
        lectures = [
            LectureSession(
                id="lec-cs204-12",
                institution_id=inst,
                course_id="course-cs204",
                title="Conditional Probability & Bayes Intuition",
                mode="Recorded",
                instructor_name="Dr. Kavita Rao",
                participant_count=34,
                join_code="CS204A",
                chapters_json=default_chapters,
                started_at=now - timedelta(minutes=32),
                active=True,
            ),
            LectureSession(
                id="lec-cs301-04",
                institution_id=inst,
                course_id="course-cs301",
                title="Dynamic Programming State Transitions",
                mode="Coding Lab",
                instructor_name="Dr. Rohan Nair",
                participant_count=28,
                join_code="CS301B",
                chapters_json=json.dumps(
                    [
                        "Overlapping subproblems",
                        "Memoization table",
                        "Bottom-up transitions",
                        "Complexity bounds",
                    ]
                ),
                started_at=now - timedelta(days=1),
                active=True,
            ),
            LectureSession(
                id="lec-ma108-09",
                institution_id=inst,
                course_id="course-ma108",
                title="Eigenvalues, Orthogonality & Projections",
                mode="Live Class",
                instructor_name="Dr. Kavita Rao",
                participant_count=41,
                join_code="MA108C",
                chapters_json=default_chapters,
                started_at=now - timedelta(days=2),
                active=True,
            ),
        ]
        db.add_all(lectures)
        await db.flush()

        db.add(
            CourseEnrollment(
                id="enr-aarav-cs204",
                institution_id=inst,
                student_id="stu-aarav",
                course_id="course-cs204",
                lecture_id="lec-cs204-12",
                joined_at=now - timedelta(minutes=30),
            )
        )

        db.add(
            ConsentPreference(
                student_id="stu-aarav",
                institution_id=inst,
                compass_playback_checks=False,
                anonymous_class_map=False,
                optional_camera_cues=False,
                remember_lesson_position=False,
                keep_practice_answers=False,
                retention_days=30,
                updated_at=now,
            )
        )

        db.add_all(
            [
                UserSession(
                    id="sess-demo-student",
                    institution_id=inst,
                    user_name="Aarav Mehta",
                    email="aarav@engageai.edu",
                    role="Student",
                    started_at=now - timedelta(minutes=25),
                    active=True,
                ),
                UserSession(
                    id="sess-demo-teacher",
                    institution_id=inst,
                    user_name="Dr. Kavita Rao",
                    email="kavita@engageai.edu",
                    role="Teacher",
                    started_at=now - timedelta(minutes=20),
                    active=True,
                ),
            ]
        )

        db.add_all(
            [
                RecapItem(
                    id="recap-1",
                    institution_id=inst,
                    lecture_id="lec-cs204-12",
                    course_id="course-cs204",
                    chapter_index=2,
                    timestamp_label="08:40",
                    title="Shrinking the denominator",
                    note="Conditioning restricts the sample space to the event you already know happened.",
                    flashcard_q="In P(A|B), which group goes in the denominator?",
                    flashcard_a="Only the outcomes where B holds true.",
                ),
                RecapItem(
                    id="recap-2",
                    institution_id=inst,
                    lecture_id="lec-cs204-12",
                    course_id="course-cs204",
                    chapter_index=3,
                    timestamp_label="11:15",
                    title="Reading conditional tree branches",
                    note="Multiply along a branch from root to leaf, then sum leaves matching the condition.",
                    flashcard_q="How do second-stage branch weights sum?",
                    flashcard_a="Conditional branches leaving any single node sum to 1.0.",
                ),
                RecapItem(
                    id="recap-cs301-1",
                    institution_id=inst,
                    lecture_id="lec-cs301-04",
                    course_id="course-cs301",
                    chapter_index=1,
                    timestamp_label="09:20",
                    title="Memoization vs. tabulation base cases",
                    note="Write the smallest subproblem boundary cleanly before looping through transitions.",
                    flashcard_q="What breaks bottom-up DP transitions most often?",
                    flashcard_a="Visiting states before their smaller subproblems are filled.",
                ),
                RecapItem(
                    id="recap-ma108-1",
                    institution_id=inst,
                    lecture_id="lec-ma108-09",
                    course_id="course-ma108",
                    chapter_index=2,
                    timestamp_label="13:05",
                    title="Orthogonal projection onto a subspace",
                    note="The residual vector b - p must be perpendicular to every basis column of A.",
                    flashcard_q="Why is A^T (b - Ax_hat) = 0 in least squares?",
                    flashcard_a="Because the error vector is orthogonal to the column space of A.",
                ),
            ]
        )

        # Primary student windows across seeded courses
        windows = [
            EngagementWindow(
                id="win-seed-aarav-1",
                institution_id=inst,
                student_id="stu-aarav",
                lecture_id="lec-cs204-12",
                chapter_index=2,
                concept_id="conditional-probability",
                mode="Recorded",
                timestamp=now - timedelta(minutes=4),
                visual_score=0.0,
                playback_score=0.81,
                interaction_score=0.76,
                visual_contribution=0.0,
                playback_contribution=0.4455,
                interaction_contribution=0.342,
                total_score=0.7875,
                confidence=76,
                camera_active=False,
                occluded_flag=False,
                compass_state="On Track",
                research_label="Highly Engaged",
                drop_risk_pct=14,
                i_am_lost=False,
                coding_runs=0,
                coding_errors=0,
                confidence_tap=3,
                evidence_quality=0.80,
                shared_record=False,
                consented_support=False,
            ),
            EngagementWindow(
                id="win-seed-aarav-cs301",
                institution_id=inst,
                student_id="stu-aarav",
                lecture_id="lec-cs301-04",
                chapter_index=1,
                concept_id="memoization-table",
                mode="Coding Lab",
                timestamp=now - timedelta(hours=3),
                visual_score=0.0,
                playback_score=0.60,
                interaction_score=0.62,
                visual_contribution=0.0,
                playback_contribution=0.33,
                interaction_contribution=0.279,
                total_score=0.609,
                confidence=76,
                camera_active=False,
                occluded_flag=False,
                compass_state="Stuck but Trying",
                research_label="Moderately Engaged",
                drop_risk_pct=38,
                i_am_lost=False,
                coding_runs=4,
                coding_errors=2,
                confidence_tap=2,
                evidence_quality=0.82,
                shared_record=False,
                consented_support=False,
            ),
            EngagementWindow(
                id="win-seed-aarav-ma108",
                institution_id=inst,
                student_id="stu-aarav",
                lecture_id="lec-ma108-09",
                chapter_index=2,
                concept_id="orthogonal-projections",
                mode="Live Class",
                timestamp=now - timedelta(days=1),
                visual_score=0.0,
                playback_score=0.90,
                interaction_score=0.88,
                visual_contribution=0.0,
                playback_contribution=0.495,
                interaction_contribution=0.396,
                total_score=0.891,
                confidence=76,
                camera_active=False,
                occluded_flag=False,
                compass_state="Deep Focus",
                research_label="Highly Engaged",
                drop_risk_pct=8,
                i_am_lost=False,
                coding_runs=0,
                coding_errors=0,
                confidence_tap=4,
                evidence_quality=0.85,
                shared_record=False,
                consented_support=False,
            ),
        ]

        # 6 distinct lost students in Chapter 2 (>= 5 threshold -> visible)
        for idx in range(6):
            windows.append(
                EngagementWindow(
                    id=f"win-seed-ch2-{idx}",
                    institution_id=inst,
                    student_id=f"stu-cohort-2-{idx}",
                    lecture_id="lec-cs204-12",
                    chapter_index=2,
                    concept_id="conditional-probability",
                    mode="Recorded",
                    timestamp=now - timedelta(minutes=3, seconds=idx * 10),
                    visual_score=0.0,
                    playback_score=0.48,
                    interaction_score=0.42,
                    visual_contribution=0.0,
                    playback_contribution=0.264,
                    interaction_contribution=0.189,
                    total_score=0.453,
                    confidence=76,
                    camera_active=False,
                    occluded_flag=False,
                    compass_state="Stuck but Trying",
                    research_label="Disengaged",
                    drop_risk_pct=52,
                    i_am_lost=True,
                    coding_runs=0,
                    coding_errors=0,
                    confidence_tap=1,
                    evidence_quality=0.76,
                    consented_support=(idx < 2),
                    support_note=(
                        "Got confused on why the denominator drops the non-green marbles."
                        if idx == 0
                        else "Need one more tree-branch walk-through."
                        if idx == 1
                        else None
                    ),
                )
            )

        # 3 distinct lost students in Chapter 3 (< 5 threshold -> server-side masked)
        for idx in range(3):
            windows.append(
                EngagementWindow(
                    id=f"win-seed-ch3-{idx}",
                    institution_id=inst,
                    student_id=f"stu-cohort-3-{idx}",
                    lecture_id="lec-cs204-12",
                    chapter_index=3,
                    concept_id="tree-diagrams",
                    mode="Recorded",
                    timestamp=now - timedelta(minutes=2, seconds=idx * 10),
                    visual_score=0.0,
                    playback_score=0.58,
                    interaction_score=0.54,
                    visual_contribution=0.0,
                    playback_contribution=0.319,
                    interaction_contribution=0.243,
                    total_score=0.562,
                    confidence=76,
                    camera_active=False,
                    occluded_flag=False,
                    compass_state="Drifting",
                    research_label="Moderately Engaged",
                    drop_risk_pct=36,
                    i_am_lost=True,
                    coding_runs=0,
                    coding_errors=0,
                    evidence_quality=0.76,
                    consented_support=False,
                )
            )

        db.add_all(windows)
        db.add(
            LMSConfig(
                id="lms-demo-1",
                institution_id=inst,
                provider="Moodle LTI 1.3",
                endpoint_url="https://lms.institution.edu/lti",
                connected=False,
                last_synced_at=None,
            )
        )
        await db.commit()


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    await seed_demo_data()
    yield
    await engine.dispose()


def create_app() -> FastAPI:
    """Construct the FastAPI application with security, CORS, logging, and v1 routes."""
    settings = get_settings()
    app = FastAPI(
        title="EngageAI Backend API",
        version="1.1.0",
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
    async def security_and_logging_middleware(request: Request, call_next):  # type: ignore[no-untyped-def]
        req_id = request.headers.get("X-Request-ID") or uuid4().hex[:12]

        # 1. Payload size guard (Content-Length + buffered read check)
        if request.method in {"POST", "PUT", "PATCH"}:
            content_length = request.headers.get("content-length")
            if content_length:
                try:
                    if int(content_length) > settings.max_request_bytes:
                        return JSONResponse(
                            status_code=413,
                            content={"detail": "Request payload exceeds allowed size limit."},
                        )
                except ValueError:
                    pass
            body = await request.body()
            if len(body) > settings.max_request_bytes:
                return JSONResponse(
                    status_code=413,
                    content={"detail": "Request payload exceeds allowed size limit."},
                )

        # 2. Sliding-window per-IP rate limit on auth & telemetry ingest routes
        path = request.url.path
        bucket: str | None = None
        if path.startswith("/api/auth/"):
            bucket = "auth"
        elif path.startswith("/api/ingest/"):
            bucket = "ingest"

        if bucket is not None:
            client_ip = request.client.host if request.client else "unknown"
            now_mono = time.monotonic()
            cutoff = now_mono - 60.0
            if len(_RATE_LIMIT_BUCKETS) > 1000:
                stale_keys = [k for k, v in _RATE_LIMIT_BUCKETS.items() if not v or v[-1] < cutoff]
                for stale_key in stale_keys:
                    _RATE_LIMIT_BUCKETS.pop(stale_key, None)
            dq = _RATE_LIMIT_BUCKETS[(client_ip, bucket)]
            while dq and dq[0] < cutoff:
                dq.popleft()
            if len(dq) >= settings.rate_limit_per_minute:
                return JSONResponse(
                    status_code=429,
                    content={"detail": "Rate limit exceeded. Please wait before retrying."},
                )
            dq.append(now_mono)

        start = time.perf_counter()
        response = await call_next(request)
        duration_ms = round((time.perf_counter() - start) * 1000, 2)
        response.headers["X-Request-ID"] = req_id
        logger.info(
            json.dumps(
                {
                    "request_id": req_id,
                    "method": request.method,
                    "path": path,
                    "status_code": response.status_code,
                    "duration_ms": duration_ms,
                }
            )
        )
        return response

    app.include_router(health.router, prefix="/api")
    app.include_router(auth_admin.router, prefix="/api")
    app.include_router(privacy.router, prefix="/api")
    app.include_router(engagement.router, prefix="/api")
    app.include_router(classroom.router, prefix="/api")
    return app


app = create_app()
